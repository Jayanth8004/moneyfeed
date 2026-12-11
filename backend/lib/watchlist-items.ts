import { and, asc, eq } from "drizzle-orm";
import type { db } from "@backend/db";
import { watchlist, watchlistItem } from "@backend/db/schema";
import { validIsin } from "@backend/lib/portfolio-lot-input";

type Database = NonNullable<typeof db>;
export type WatchlistItemInput = { isin: string; issuerLabel: string };

export function parseWatchlistItemInput(value: unknown): WatchlistItemInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const isin = typeof input.isin === "string" ? input.isin.trim().toUpperCase() : "";
  const issuerLabel = typeof input.issuerLabel === "string" ? input.issuerLabel.trim() : "";
  return validIsin(isin) && issuerLabel.length >= 1 && issuerLabel.length <= 120 ? { isin, issuerLabel } : null;
}

export async function ownerHasWatchlist(database: Database, ownerUserId: string, watchlistId: string): Promise<boolean> {
  const [row] = await database.select({ id: watchlist.id }).from(watchlist)
    .where(and(eq(watchlist.id, watchlistId), eq(watchlist.ownerUserId, ownerUserId))).limit(1);
  return Boolean(row);
}

export async function listWatchlistItems(database: Database, ownerUserId: string, watchlistId: string) {
  return database.select({ id: watchlistItem.id, isin: watchlistItem.isin,
    issuerLabel: watchlistItem.issuerLabel, createdAt: watchlistItem.createdAt })
    .from(watchlistItem).where(and(eq(watchlistItem.ownerUserId, ownerUserId), eq(watchlistItem.watchlistId, watchlistId)))
    .orderBy(asc(watchlistItem.createdAt), asc(watchlistItem.id));
}

export async function createWatchlistItem(database: Database, ownerUserId: string, watchlistId: string,
  input: WatchlistItemInput) {
  const [row] = await database.insert(watchlistItem).values({
    id: crypto.randomUUID(), ownerUserId, watchlistId, ...input,
  }).returning({ id: watchlistItem.id, isin: watchlistItem.isin,
    issuerLabel: watchlistItem.issuerLabel, createdAt: watchlistItem.createdAt });
  return row;
}

export async function deleteWatchlistItem(database: Database, ownerUserId: string,
  watchlistId: string, itemId: string): Promise<boolean> {
  const removed = await database.delete(watchlistItem).where(and(eq(watchlistItem.id, itemId),
    eq(watchlistItem.watchlistId, watchlistId), eq(watchlistItem.ownerUserId, ownerUserId)))
    .returning({ id: watchlistItem.id });
  return removed.length > 0;
}
