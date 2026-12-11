import type { db } from "@backend/db";
import { createPortfolio, createWatchlist, listPortfolios, listWatchlists } from "@backend/lib/user-collections";
import { databaseErrorCode, validCollectionName } from "@backend/lib/collection-guards";
import { readBoundedJson } from "@backend/lib/bounded-json";

type Database = NonNullable<typeof db>;
type Kind = "watchlist" | "portfolio";
type UserResult = { userId: string } | { response: Response };
type CollectionApiOptions = {
  kind: Kind;
  database: Database | null;
  expectedOrigin: string;
  resolveUser: (request: Request) => Promise<UserResult>;
};

const responseHeaders = { "Cache-Control": "no-store" };

export function createCollectionApi({ kind, database, expectedOrigin, resolveUser }: CollectionApiOptions) {
  const plural = kind === "watchlist" ? "watchlists" : "portfolios";

  async function GET(request: Request) {
    try {
      if (!database) return Response.json({ error: "Storage is not configured yet." }, { status: 503, headers: responseHeaders });
      const user = await resolveUser(request);
      if ("response" in user) return user.response;
      const items = kind === "watchlist"
        ? await listWatchlists(database, user.userId)
        : await listPortfolios(database, user.userId);
      return Response.json({ [plural]: items }, { headers: responseHeaders });
    } catch (error) {
      console.error(`Moneyfeed ${kind} request failed`, { errorType: error instanceof Error ? error.name : "UnknownError" });
      return Response.json({ error: `${kind === "watchlist" ? "Watchlists" : "Portfolios"} are temporarily unavailable.` }, { status: 500, headers: responseHeaders });
    }
  }

  async function POST(request: Request) {
    let origin: string;
    try { origin = new URL(request.headers.get("origin") ?? "").origin; } catch { origin = ""; }
    if (!origin || origin !== expectedOrigin) return Response.json({ error: "Request origin is not allowed." }, { status: 403, headers: responseHeaders });
    try {
      if (!database) return Response.json({ error: "Storage is not configured yet." }, { status: 503, headers: responseHeaders });
      const user = await resolveUser(request);
      if ("response" in user) return user.response;
      const parsed = await readBoundedJson(request, 16_384);
      if (parsed.status === "too_large") return Response.json({ error: "Request body is too large." }, { status: 413, headers: responseHeaders });
      if (parsed.status === "invalid") {
        return Response.json({ error: "Request body must be valid JSON." }, { status: 400, headers: responseHeaders });
      }
      const body = parsed.value;
      const name = body && typeof body === "object" && "name" in body ? body.name : undefined;
      if (!validCollectionName(name)) {
        return Response.json({ error: "Enter a name between 1 and 80 characters." }, { status: 400, headers: responseHeaders });
      }
      const item = kind === "watchlist"
        ? await createWatchlist(database, user.userId, name.trim())
        : await createPortfolio(database, user.userId, name.trim());
      return Response.json({ [kind]: item }, { status: 201, headers: responseHeaders });
    } catch (error) {
      if (databaseErrorCode(error) === "23505") {
        return Response.json({ error: `A ${kind} with that name already exists.` }, { status: 409, headers: responseHeaders });
      }
      console.error(`Moneyfeed ${kind} creation failed`, { errorType: error instanceof Error ? error.name : "UnknownError" });
      return Response.json({ error: `${kind === "watchlist" ? "Watchlists" : "Portfolios"} are temporarily unavailable.` }, { status: 500, headers: responseHeaders });
    }
  }

  return { GET, POST };
}
