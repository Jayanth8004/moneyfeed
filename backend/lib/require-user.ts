import { dbReady } from "@backend/db";
import { getAuth } from "@backend/lib/auth";

export type AuthenticatedUserResult =
  | { userId: string }
  | { response: Response };

export async function requireUser(request: Request): Promise<AuthenticatedUserResult> {
  await dbReady;
  const auth = getAuth();
  if (!auth) {
    return { response: Response.json({ error: "Authentication is not configured yet." }, { status: 503, headers: { "Cache-Control": "no-store" } }) };
  }

  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return { response: Response.json({ error: "Sign in to continue." }, { status: 401, headers: { "Cache-Control": "no-store" } }) };
  }

  return { userId: session.user.id };
}

export function isResponse(value: AuthenticatedUserResult): value is { response: Response } {
  return "response" in value;
}
