import type { db } from "@/db";
import { searchStoredSecurities } from "@/market/search-stored-securities";
import { allowPublicRequest } from "@/lib/api-rate-limit";

type Database = NonNullable<typeof db>;
const headers = { "Cache-Control": "no-store" };

export function createSecuritySearchApi(options: { database: Database | null; now?: () => Date;
  rateLimitSecret?: string; clientAddress?: (request: Request) => string | null; maxRequests?: number }) {
  async function GET(request: Request): Promise<Response> {
    if (!options.database) return Response.json({ status: "unavailable", reason: "Security search is not configured yet." },
      { status: 503, headers });
    const query = new URL(request.url).searchParams.get("q") ?? "";
    if (query.trim().length < 2 || query.trim().length > 80)
      return Response.json({ error: "Enter 2 to 80 characters to search." }, { status: 400, headers });
    const address = options.clientAddress?.(request);
    if (!address || !options.rateLimitSecret || options.rateLimitSecret.length < 32) return Response.json({ status: "unavailable",
      reason: "Security search is temporarily unavailable." }, { status: 503, headers });
    try {
      const now = (options.now ?? (() => new Date()))();
      const allowed = await allowPublicRequest(options.database, "market-search", address,
        options.rateLimitSecret, now, options.maxRequests ?? 30);
      if (!allowed.allowed) return Response.json({ error: "Too many searches. Try again shortly." },
        { status: 429, headers: { ...headers, "Retry-After": String(allowed.retryAfterSeconds) } });
      const result = await searchStoredSecurities(options.database, query, now);
      return Response.json(result, { status: result.status === "ready" ? 200 : 503, headers });
    } catch {
      return Response.json({ status: "unavailable", reason: "Security search is temporarily unavailable." },
        { status: 503, headers });
    }
  }
  return { GET };
}
