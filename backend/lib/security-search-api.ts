import type { db } from "@backend/db";
import { searchStoredSecurities, indiaDate } from "@backend/market/search-stored-securities";
import { allowPublicRequest } from "@backend/lib/api-rate-limit";
import type { LiveSearchMatch } from "@backend/market/live-provider";

type Database = NonNullable<typeof db>;
const headers = { "Cache-Control": "no-store" };

export type LiveSearchProvider = {
  searchSecurities(query: string): Promise<LiveSearchMatch[]>;
};

export function createSecuritySearchApi(options: {
  database: Database | null;
  now?: () => Date;
  rateLimitSecret?: string;
  clientAddress?: (request: Request) => string | null;
  maxRequests?: number;
  liveProvider?: LiveSearchProvider | null;
}) {
  async function GET(request: Request): Promise<Response> {
    if (!options.database && !options.liveProvider) {
      return Response.json(
        { status: "unavailable", reason: "Security search is not configured yet." },
        { status: 503, headers },
      );
    }
    const query = new URL(request.url).searchParams.get("q") ?? "";
    if (query.trim().length < 2 || query.trim().length > 80) {
      return Response.json({ error: "Enter 2 to 80 characters to search." }, { status: 400, headers });
    }
    const address = options.clientAddress?.(request);
    const now = (options.now ?? (() => new Date()))();

    if (options.database) {
      if (!address || !options.rateLimitSecret || options.rateLimitSecret.length < 32) {
        return Response.json(
          { status: "unavailable", reason: "Security search is temporarily unavailable." },
          { status: 503, headers },
        );
      }
      try {
        const allowed = await allowPublicRequest(
          options.database,
          "market-search",
          address,
          options.rateLimitSecret,
          now,
          options.maxRequests ?? 30,
        );
        if (!allowed.allowed) {
          return Response.json(
            { error: "Too many searches. Try again shortly." },
            { status: 429, headers: { ...headers, "Retry-After": String(allowed.retryAfterSeconds) } },
          );
        }
        const stored = await searchStoredSecurities(options.database, query, now);
        if (stored.status === "ready") {
          return Response.json(stored, { status: 200, headers });
        }
      } catch {
        if (!options.liveProvider) {
          return Response.json(
            { status: "unavailable", reason: "Security search is temporarily unavailable." },
            { status: 503, headers },
          );
        }
      }
    }

    if (options.liveProvider) {
      try {
        const matches = await options.liveProvider.searchSecurities(query);
        return Response.json(
          {
            status: "ready",
            asOf: indiaDate(now),
            matches,
            truncated: matches.length >= 20,
            coverage: matches.some((m) => m.isDemoMode) ? "demo_provider_records" : "configured_provider_records",
          },
          { status: 200, headers },
        );
      } catch {
        return Response.json(
          { status: "unavailable", reason: "Security search is temporarily unavailable." },
          { status: 503, headers },
        );
      }
    }

    return Response.json(
      { status: "unavailable", reason: "No verified security-master source permits display." },
      { status: 503, headers },
    );
  }
  return { GET };
}
