import { randomUUID } from "node:crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@backend/db";
import { assistantConversation, assistantMessage } from "@backend/db/schema";
import { allowPublicRequest } from "@backend/lib/api-rate-limit";
import { readBoundedJson } from "@backend/lib/bounded-json";
import { isResponse, requireUser } from "@backend/lib/require-user";
import { trustedClientAddress } from "@backend/lib/trusted-client-address";
import { createAssistantOrchestrator, getAssistantProviderConfig } from "@backend/assistant/orchestrator";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request): Promise<Response> {
  const aiConfig = getAssistantProviderConfig();
  const statusPayload = {
    configured: Boolean(aiConfig),
    provider: aiConfig?.kind ?? null,
    model: aiConfig?.model ?? null,
  };

  if (!db) {
    return Response.json({ ...statusPayload, conversations: [], messages: [] }, { headers });
  }

  const user = await requireUser(request);
  if (isResponse(user)) {
    // Allow UI to see whether AI provider is configured while keeping conversations private.
    return Response.json({ ...statusPayload, signedIn: false, conversations: [], messages: [] }, { headers });
  }

  const conversationId = new URL(request.url).searchParams.get("conversationId")?.trim();
  const conversations = await db
    .select({
      id: assistantConversation.id,
      title: assistantConversation.title,
      updatedAt: assistantConversation.updatedAt,
    })
    .from(assistantConversation)
    .where(eq(assistantConversation.ownerUserId, user.userId))
    .orderBy(desc(assistantConversation.updatedAt))
    .limit(25);

  let messages: Array<{
    id: string;
    role: string;
    content: string;
    citations: unknown[];
    createdAt: Date;
  }> = [];

  if (conversationId && conversations.some((c) => c.id === conversationId)) {
    const rows = await db
      .select({
        id: assistantMessage.id,
        role: assistantMessage.role,
        content: assistantMessage.content,
        citationsJson: assistantMessage.citationsJson,
        createdAt: assistantMessage.createdAt,
      })
      .from(assistantMessage)
      .where(
        and(
          eq(assistantMessage.conversationId, conversationId),
          eq(assistantMessage.ownerUserId, user.userId),
        ),
      )
      .orderBy(asc(assistantMessage.createdAt));

    messages = rows.map((row) => ({
      id: row.id,
      role: row.role,
      content: row.content,
      citations: row.citationsJson ? (JSON.parse(row.citationsJson) as unknown[]) : [],
      createdAt: row.createdAt,
    }));
  }

  return Response.json({ ...statusPayload, signedIn: true, conversations, messages }, { headers });
}

export async function POST(request: Request): Promise<Response> {
  const expectedOrigin = process.env.BETTER_AUTH_URL ?? new URL(request.url).origin;
  let origin = "";
  try {
    origin = new URL(request.headers.get("origin") ?? "").origin;
  } catch {
    origin = "";
  }
  if (!origin || origin !== expectedOrigin) {
    return Response.json({ error: "Request origin is not allowed." }, { status: 403, headers });
  }

  const aiConfig = getAssistantProviderConfig();
  const orchestrator = createAssistantOrchestrator({ config: aiConfig });

  const parsed = await readBoundedJson(request, 16_384);
  if (parsed.status === "too_large") {
    return Response.json({ error: "Message is too large." }, { status: 413, headers });
  }
  if (parsed.status === "invalid" || !parsed.value || typeof parsed.value !== "object") {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400, headers });
  }

  const body = parsed.value as { question?: unknown; conversationId?: unknown };
  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (question.length < 2 || question.length > 2_000) {
    return Response.json({ error: "Enter a question between 2 and 2,000 characters." }, { status: 400, headers });
  }

  let userId: string | null = null;
  if (db) {
    const authUser = await requireUser(request);
    if (isResponse(authUser)) return authUser.response;
    userId = authUser.userId;

    const address = trustedClientAddress(
      request.headers,
      process.env.AUTH_CLIENT_IP_HEADER,
      process.env.NODE_ENV === "production",
    );
    const secret = process.env.BETTER_AUTH_SECRET;
    if (address && secret && secret.length >= 32) {
      const allowed = await allowPublicRequest(db, "assistant", address, secret, new Date(), 20);
      if (!allowed.allowed) {
        return Response.json(
          { error: "Too many assistant requests. Try again shortly." },
          { status: 429, headers: { ...headers, "Retry-After": String(allowed.retryAfterSeconds) } },
        );
      }
    }
  } else if (process.env.NODE_ENV === "production") {
    return Response.json({ error: "Assistant storage is not configured." }, { status: 503, headers });
  }

  let conversationId = typeof body.conversationId === "string" && body.conversationId.trim() ? body.conversationId.trim() : null;
  let history: Array<{ role: "user" | "assistant"; content: string }> = [];

  if (db && userId) {
    if (conversationId) {
      const [owned] = await db
        .select({ id: assistantConversation.id })
        .from(assistantConversation)
        .where(
          and(
            eq(assistantConversation.id, conversationId),
            eq(assistantConversation.ownerUserId, userId),
          ),
        );
      if (!owned) {
        return Response.json({ error: "Conversation not found." }, { status: 404, headers });
      }
      const rows = await db
        .select({ role: assistantMessage.role, content: assistantMessage.content })
        .from(assistantMessage)
        .where(
          and(
            eq(assistantMessage.conversationId, conversationId),
            eq(assistantMessage.ownerUserId, userId),
          ),
        )
        .orderBy(asc(assistantMessage.createdAt));
      history = rows.map((r) => ({
        role: r.role === "assistant" ? "assistant" : "user",
        content: r.content,
      }));
    } else {
      conversationId = randomUUID();
      await db.insert(assistantConversation).values({
        id: conversationId,
        ownerUserId: userId,
        title: question.slice(0, 80),
      });
    }
  }

  const result = await orchestrator.ask({
    database: db,
    userId,
    history,
    question,
  });

  if (result.status === "unavailable") {
    return Response.json(result, { status: 503, headers });
  }

  if (db && userId && conversationId) {
    const now = new Date();
    await db.insert(assistantMessage).values([
      {
        id: randomUUID(),
        conversationId,
        ownerUserId: userId,
        role: "user",
        content: question,
        citationsJson: null,
        createdAt: now,
      },
      {
        id: randomUUID(),
        conversationId,
        ownerUserId: userId,
        role: "assistant",
        content: result.reply,
        citationsJson: JSON.stringify(result.citations),
        createdAt: new Date(now.getTime() + 1),
      },
    ]);
    await db
      .update(assistantConversation)
      .set({ updatedAt: now })
      .where(eq(assistantConversation.id, conversationId));
  }

  return Response.json(
    {
      status: "ready",
      conversationId,
      provider: result.provider,
      model: result.model,
      reply: result.reply,
      citations: result.citations,
    },
    { headers },
  );
}

export async function DELETE(request: Request): Promise<Response> {
  if (!db) return Response.json({ error: "Storage unavailable." }, { status: 503, headers });
  const expectedOrigin = process.env.BETTER_AUTH_URL ?? new URL(request.url).origin;
  let origin = "";
  try {
    origin = new URL(request.headers.get("origin") ?? "").origin;
  } catch {
    origin = "";
  }
  if (!origin || origin !== expectedOrigin) {
    return Response.json({ error: "Request origin is not allowed." }, { status: 403, headers });
  }

  const user = await requireUser(request);
  if (isResponse(user)) return user.response;

  const parsed = await readBoundedJson(request, 4_096);
  if (parsed.status !== "ok" || !parsed.value || typeof parsed.value !== "object") {
    return Response.json({ error: "Invalid JSON body." }, { status: 400, headers });
  }
  const conversationId =
    "conversationId" in parsed.value && typeof parsed.value.conversationId === "string"
      ? parsed.value.conversationId.trim()
      : "";
  if (!conversationId) {
    return Response.json({ error: "conversationId is required." }, { status: 400, headers });
  }

  await db
    .delete(assistantConversation)
    .where(
      and(
        eq(assistantConversation.id, conversationId),
        eq(assistantConversation.ownerUserId, user.userId),
      ),
    );

  return Response.json({ deleted: true }, { headers });
}
