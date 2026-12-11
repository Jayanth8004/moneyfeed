import { db, dbReady } from "@backend/db";
import { allowPublicRequest } from "@backend/lib/api-rate-limit";
import { readBoundedJson } from "@backend/lib/bounded-json";
import { trustedClientAddress } from "@backend/lib/trusted-client-address";
import { analyzeStockWithAgents } from "@backend/assistant/multi-agent-analyzer";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };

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
      const allowed = await allowPublicRequest(db, "agents-analyze", address, secret, new Date(), 20);
      if (!allowed.allowed) {
        return Response.json(
          { error: "Too many agent analysis requests. Try again shortly." },
          { status: 429, headers: { ...headers, "Retry-After": String(allowed.retryAfterSeconds) } },
        );
      }
    }
  } else if (process.env.NODE_ENV === "production") {
    return Response.json({ status: "unavailable", reason: "Agent analysis is not configured for production." }, { status: 503, headers });
  }

  const parsed = await readBoundedJson(request, 4_096);
  if (parsed.status === "too_large") {
    return Response.json({ error: "Request body is too large." }, { status: 413, headers });
  }
  if (parsed.status !== "ok" || !parsed.value || typeof parsed.value !== "object") {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400, headers });
  }

  const symbol =
    "symbol" in parsed.value && typeof parsed.value.symbol === "string"
      ? parsed.value.symbol.trim()
      : "";
  if (symbol.length < 1 || symbol.length > 24) {
    return Response.json({ error: "Provide an NSE stock symbol or ISIN." }, { status: 400, headers });
  }

  const result = await analyzeStockWithAgents(symbol);
  const status = result.status === "unavailable" ? 503 : 200;
  return Response.json(result, { status, headers });
}
