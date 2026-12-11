import { asc, eq } from "drizzle-orm";
import type { db } from "@backend/db";
import { portfolio, watchlist } from "@backend/db/schema";

type Database = NonNullable<typeof db>;

export async function listWatchlists(database: Database, ownerUserId: string) {
  return database
    .select({ id: watchlist.id, name: watchlist.name, createdAt: watchlist.createdAt, updatedAt: watchlist.updatedAt })
    .from(watchlist)
    .where(eq(watchlist.ownerUserId, ownerUserId))
    .orderBy(asc(watchlist.createdAt), asc(watchlist.id));
}

export async function createWatchlist(database: Database, ownerUserId: string, name: string) {
  const [created] = await database
    .insert(watchlist)
    .values({ id: crypto.randomUUID(), ownerUserId, name })
    .returning({ id: watchlist.id, name: watchlist.name, createdAt: watchlist.createdAt, updatedAt: watchlist.updatedAt });
  return created;
}

export async function listPortfolios(database: Database, ownerUserId: string) {
  return database
    .select({ id: portfolio.id, name: portfolio.name, createdAt: portfolio.createdAt, updatedAt: portfolio.updatedAt })
    .from(portfolio)
    .where(eq(portfolio.ownerUserId, ownerUserId))
    .orderBy(asc(portfolio.createdAt), asc(portfolio.id));
}

export async function createPortfolio(database: Database, ownerUserId: string, name: string) {
  const [created] = await database
    .insert(portfolio)
    .values({ id: crypto.randomUUID(), ownerUserId, name })
    .returning({ id: portfolio.id, name: portfolio.name, createdAt: portfolio.createdAt, updatedAt: portfolio.updatedAt });
  return created;
}
