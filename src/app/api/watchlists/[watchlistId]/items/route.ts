import { db } from "@backend/db";
import { createWatchlistItemApi } from "@backend/lib/watchlist-item-api";
import { requireUser } from "@backend/lib/require-user";

const api = createWatchlistItemApi({
  database: db,
  expectedOrigin: new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000").origin,
  resolveUser: requireUser,
});

type Context = { params: Promise<{ watchlistId: string }> };
export async function GET(request: Request, { params }: Context) {
  return api.GET(request, (await params).watchlistId);
}
export async function POST(request: Request, { params }: Context) {
  return api.POST(request, (await params).watchlistId);
}
export async function DELETE(request: Request, { params }: Context) {
  return api.DELETE(request, (await params).watchlistId);
}
