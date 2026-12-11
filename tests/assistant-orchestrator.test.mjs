import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import * as schema from "../backend/db/schema.ts";
import { assistantConversation, assistantMessage } from "../backend/db/schema.ts";
import { createMoneyfeedAuth } from "../backend/lib/create-auth.ts";
import { createAssistantOrchestrator, getAssistantProviderConfig } from "../backend/assistant/orchestrator.ts";
import { executeAssistantTool } from "../backend/assistant/tools.ts";

test("assistant fails closed when no AI key is configured", async () => {
  assert.equal(getAssistantProviderConfig({}), null);
  const orchestrator = createAssistantOrchestrator({ config: null });
  const result = await orchestrator.ask({
    database: null,
    userId: null,
    history: [],
    question: "Analyze RELIANCE",
  });
  assert.equal(result.status, "unavailable");
  if (result.status === "unavailable") {
    assert.match(result.reason, /GEMINI_API_KEY|OPENAI_API_KEY/);
  }
});

test("assistant executes Gemini tool loop and preserves tool citations", async () => {
  let turn = 0;
  const mockFetch = async () => {
    turn++;
    if (turn === 1) {
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: {
                      name: "estimate_tax_and_lawful_planning",
                      args: {
                        gainRupees: 10000000,
                        netConsiderationRupees: 15000000,
                        holdingType: "long_term",
                        houseReinvestmentRupees: 15000000,
                      },
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [{ text: "Under Section 86, full reinvestment of ₹1.5 Cr legally exempts the ₹1 Cr LTCG." }],
            },
          },
        ],
      }),
      { status: 200 },
    );
  };

  const orchestrator = createAssistantOrchestrator({
    config: { kind: "gemini", apiKey: "test-only-key", model: "gemini-2.5-flash" },
    fetchImpl: mockFetch,
    toolRunner: executeAssistantTool,
  });

  const result = await orchestrator.ask({
    database: null,
    userId: null,
    history: [],
    question: "How can I legally reduce tax on ₹1 Crore LTCG?",
  });

  assert.equal(result.status, "ready");
  if (result.status !== "ready") return;
  assert.equal(result.citations.length, 1);
  assert.equal(result.citations[0].tool, "estimate_tax_and_lawful_planning");
  assert.match(result.reply, /Section 86/);
});

test("assistant conversations enforce owner foreign key isolation and cascade deletion", async (t) => {
  const client = new PGlite();
  t.after(() => client.close());
  const files = (await readdir(new URL("../drizzle/", import.meta.url)))
    .filter((name) => /^\d+.*\.sql$/.test(name))
    .sort();
  for (const file of files) {
    await client.exec(
      (await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8")).replaceAll("--> statement-breakpoint", ""),
    );
  }
  const database = drizzle(client, { schema });
  const auth = createMoneyfeedAuth(database, {
    secret: "test-only-secret-not-used-outside-this-isolated-test",
    baseURL: "http://localhost:3000",
    sendEmail: async () => {},
  });

  const res1 = await auth.handler(
    new Request("http://localhost:3000/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-for": "203.0.113.1" },
      body: JSON.stringify({ email: "a1@example.test", name: "User One", password: "Correct-Horse-Battery-12!" }),
    }),
  );
  const res2 = await auth.handler(
    new Request("http://localhost:3000/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-for": "203.0.113.2" },
      body: JSON.stringify({ email: "a2@example.test", name: "User Two", password: "Correct-Horse-Battery-12!" }),
    }),
  );
  const u1 = (await res1.json()).user.id;
  const u2 = (await res2.json()).user.id;

  await database.insert(assistantConversation).values({ id: "conv-1", ownerUserId: u1, title: "Private chat" });
  await database.insert(assistantMessage).values({
    id: "msg-1",
    conversationId: "conv-1",
    ownerUserId: u1,
    role: "user",
    content: "Hello",
  });

  await assert.rejects(() =>
    database.insert(assistantMessage).values({
      id: "msg-cross",
      conversationId: "conv-1",
      ownerUserId: u2,
      role: "user",
      content: "Cross-tenant hijack",
    }),
  );

  await database.delete(assistantConversation).where(eq(assistantConversation.id, "conv-1"));
  const remaining = await database.select().from(assistantMessage);
  assert.equal(remaining.length, 0);
});
