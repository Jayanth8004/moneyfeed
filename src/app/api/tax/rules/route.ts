import { db, dbReady } from "@backend/db";
import { allowPublicRequest } from "@backend/lib/api-rate-limit";
import { trustedClientAddress } from "@backend/lib/trusted-client-address";
import { getLatestTaxSyncReport, syncOfficialTaxSources } from "@backend/tax/rule-registry";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };

export async function GET(): Promise<Response> {
  try {
    await dbReady;
    const report = await getLatestTaxSyncReport(db);
    return Response.json(report, { headers });
  } catch {
    return Response.json({ error: "Tax rules are temporarily unavailable." }, { status: 503, headers });
  }
}

export async function POST(request: Request): Promise<Response> {
  await dbReady;
  if (db) {
    const address = trustedClientAddress(
      request.headers,
      process.env.AUTH_CLIENT_IP_HEADER,
      process.env.NODE_ENV === "production",
    );
    const secret = process.env.BETTER_AUTH_SECRET;
    if (address && secret && secret.length >= 32) {
      const allowed = await allowPublicRequest(db, "tax-sync", address, secret, new Date(), 10);
      if (!allowed.allowed) {
        return Response.json(
          { error: "Too many rule refresh checks. Try again shortly." },
          { status: 429, headers: { ...headers, "Retry-After": String(allowed.retryAfterSeconds) } },
        );
      }
    }
  }
  try {
    const report = await syncOfficialTaxSources(db);
    return Response.json(report, { headers });
  } catch {
    return Response.json({ error: "Could not refresh official tax rules right now." }, { status: 503, headers });
  }
}
