import type { db } from "@backend/db";
import { readBoundedJson } from "@backend/lib/bounded-json";
import { databaseErrorCode } from "@backend/lib/collection-guards";
import { createWatchlistItem, deleteWatchlistItem, listWatchlistItems, ownerHasWatchlist,
  parseWatchlistItemInput } from "@backend/lib/watchlist-items";

type Database = NonNullable<typeof db>;
type UserResult = { userId: string } | { response: Response };
const headers = { "Cache-Control": "no-store" };
const reply = (error: string, status: number) => Response.json({ error }, { status, headers });

export function createWatchlistItemApi(options: {
  database: Database | null;
  expectedOrigin: string;
  resolveUser: (request: Request) => Promise<UserResult>;
}) {
  async function context(request: Request, watchlistId: string): Promise<UserResult> {
    if (!options.database) return { response: reply("Storage is not configured yet.", 503) };
    const user = await options.resolveUser(request);
    if ("response" in user) return user;
    if (!await ownerHasWatchlist(options.database, user.userId, watchlistId))
      return { response: reply("Watchlist not found.", 404) };
    return user;
  }
  function sameOrigin(request: Request): boolean {
    try { return new URL(request.headers.get("origin") ?? "").origin === options.expectedOrigin; }
    catch { return false; }
  }
  async function GET(request: Request, watchlistId: string): Promise<Response> {
    try {
      const user = await context(request, watchlistId);
      if ("response" in user) return user.response;
      return Response.json({ items: await listWatchlistItems(options.database!, user.userId, watchlistId) }, { headers });
    } catch { return reply("Watchlist entries are temporarily unavailable.", 500); }
  }
  async function POST(request: Request, watchlistId: string): Promise<Response> {
    if (!sameOrigin(request)) return reply("Request origin is not allowed.", 403);
    try {
      const user = await context(request, watchlistId);
      if ("response" in user) return user.response;
      const parsed = await readBoundedJson(request, 16_384);
      if (parsed.status === "too_large") return reply("Request body is too large.", 413);
      if (parsed.status === "invalid") return reply("Request body must be valid JSON.", 400);
      const input = parseWatchlistItemInput(parsed.value);
      if (!input) return reply("Enter a valid ISIN and issuer name.", 400);
      const item = await createWatchlistItem(options.database!, user.userId, watchlistId, input);
      return Response.json({ item }, { status: 201, headers });
    } catch (error) {
      if (databaseErrorCode(error) === "23505") return reply("This ISIN is already in the watchlist.", 409);
      if (databaseErrorCode(error) === "23503") return reply("Watchlist not found.", 404);
      return reply("Could not save this watchlist entry.", 500);
    }
  }
  async function DELETE(request: Request, watchlistId: string): Promise<Response> {
    if (!sameOrigin(request)) return reply("Request origin is not allowed.", 403);
    try {
      const user = await context(request, watchlistId);
      if ("response" in user) return user.response;
      const parsed = await readBoundedJson(request, 16_384);
      if (parsed.status === "too_large") return reply("Request body is too large.", 413);
      if (parsed.status === "invalid") return reply("Request body must be valid JSON.", 400);
      const itemId = parsed.value && typeof parsed.value === "object" && "itemId" in parsed.value ? parsed.value.itemId : null;
      if (typeof itemId !== "string" || !/^[0-9a-f-]{36}$/i.test(itemId)) return reply("A valid entry ID is required.", 400);
      if (!await deleteWatchlistItem(options.database!, user.userId, watchlistId, itemId)) return reply("Entry not found.", 404);
      return Response.json({ deleted: true }, { headers });
    } catch { return reply("Could not remove this watchlist entry.", 500); }
  }
  return { GET, POST, DELETE };
}
