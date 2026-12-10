import { db } from "@/db";
import { isResponse, requireUser } from "@/lib/require-user";
import { getTheme, setTheme } from "@/lib/user-preferences";
import { validTheme } from "@/lib/theme-preference";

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
  let body: unknown;
  try { body = await request.json(); } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400, headers });
  }
  const theme = body && typeof body === "object" && "theme" in body ? body.theme : undefined;
  if (!validTheme(theme)) return Response.json({ error: "Choose light, dark, or system." }, { status: 400, headers });
  try {
    await setTheme(db, user.userId, theme);
    return Response.json({ theme }, { headers });
  } catch {
    return Response.json({ error: "Could not save preferences." }, { status: 500, headers });
  }
}
