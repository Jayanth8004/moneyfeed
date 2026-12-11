import { timingSafeEqual } from "node:crypto";

export function authorizedScheduledJob(request: Request, configuredSecret: string | undefined): boolean {
  if (!configuredSecret || configuredSecret.length < 32) return false;
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return false;
  const supplied = authorization.slice(7);
  const actualBytes = Buffer.from(supplied);
  const expectedBytes = Buffer.from(configuredSecret);
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}
