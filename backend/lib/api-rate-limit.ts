import { createHmac, randomUUID } from "node:crypto";
import { and, like, lt, sql } from "drizzle-orm";
import type { db } from "@backend/db";
import { rateLimit } from "@backend/db/schema";

type Database = NonNullable<typeof db>;

export async function allowPublicRequest(database: Database, scope: string, clientAddress: string,
  secret: string, now = new Date(), maximum = 30, windowMs = 60_000): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  if (!scope || !clientAddress || secret.length < 32 || !Number.isFinite(now.valueOf()) ||
      !Number.isInteger(maximum) || maximum < 1 || !Number.isInteger(windowMs) || windowMs < 1) {
    return { allowed: false, retryAfterSeconds: 60 };
  }
  const key = `moneyfeed:${scope}:${createHmac("sha256", secret).update(clientAddress).digest("hex")}`;
  const timestamp = now.valueOf();
  const boundary = timestamp - windowMs;
  const [row] = await database.insert(rateLimit).values({ id: randomUUID(), key, count: 1, lastRequest: timestamp })
    .onConflictDoUpdate({ target: rateLimit.key, set: {
      count: sql`CASE WHEN ${rateLimit.lastRequest} <= ${boundary} THEN 1 ELSE ${rateLimit.count} + 1 END`,
      lastRequest: sql`CASE WHEN ${rateLimit.lastRequest} <= ${boundary} THEN ${timestamp} ELSE ${rateLimit.lastRequest} END`,
    } }).returning({ count: rateLimit.count, windowStartedAt: rateLimit.lastRequest });
  return { allowed: row.count <= maximum,
    retryAfterSeconds: Math.max(1, Math.ceil((row.windowStartedAt + windowMs - timestamp) / 1000)) };
}

export async function purgeExpiredPublicRateLimits(database: Database, asOf: Date): Promise<void> {
  if (!Number.isFinite(asOf.valueOf())) throw new Error("A valid retention cutoff is required.");
  const cutoff = asOf.valueOf() - 24 * 60 * 60 * 1000;
  await database.delete(rateLimit).where(and(
    like(rateLimit.key, "moneyfeed:%"),
    lt(rateLimit.lastRequest, cutoff),
  ));
}
