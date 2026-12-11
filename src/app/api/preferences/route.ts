import { db } from "@backend/db";
import { isResponse, requireUser } from "@backend/lib/require-user";
import { getTheme, setTheme } from "@backend/lib/user-preferences";
import { validTheme } from "@backend/lib/theme-preference";
import { readBoundedJson } from "@backend/lib/bounded-json";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  if (!db) return Response.json({ error: "Storage is not configured yet." }, { status: 503, headers });
  const user = await requireUser(request);
  if (isResponse(user)) return user.response;
  try {
    return Response.json({ theme: await getTheme(db, user.userId) }, { headers });
  } catch {
    return Response.json({ error: "Preferences are temporarily unavailable." }, { status: 500, headers });
  }
}

export async function PUT(request: Request) {
  const expectedOrigin = new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000").origin;
  if (request.headers.get("origin") !== expectedOrigin) {
    return Response.json({ error: "Request origin is not allowed." }, { status: 403, headers });
  }
  if (!db) return Response.json({ error: "Storage is not configured yet." }, { status: 503, headers });
  const user = await requireUser(request);
  if (isResponse(user)) return user.response;
  const parsed = await readBoundedJson(request, 16_384);
  if (parsed.status === "too_large") return Response.json({ error: "Request body is too large." }, { status: 413, headers });
  if (parsed.status === "invalid") {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400, headers });
  }
  const body = parsed.value;
  const theme = body && typeof body === "object" && "theme" in body ? body.theme : undefined;
  if (!validTheme(theme)) return Response.json({ error: "Choose light, dark, or system." }, { status: 400, headers });
  try {
    await setTheme(db, user.userId, theme);
    return Response.json({ theme }, { headers });
  } catch {
    return Response.json({ error: "Could not save preferences." }, { status: 500, headers });
  }
}
