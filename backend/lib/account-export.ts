import { asc, eq } from "drizzle-orm";
import type { db } from "@backend/db";
import { portfolio, portfolioLot, portfolioLotSale, userPreference, watchlist, watchlistItem } from "@backend/db/schema";
import { validTheme } from "@backend/lib/theme-preference";

type Database = NonNullable<typeof db>;

export async function exportAccountRecords(database: Database, ownerUserId: string, exportedAt = new Date()) {
  const [watchlists, watchlistItems, portfolios, lots, sales, preferences] = await Promise.all([
    database.select({ id: watchlist.id, name: watchlist.name, createdAt: watchlist.createdAt })
      .from(watchlist).where(eq(watchlist.ownerUserId, ownerUserId)).orderBy(asc(watchlist.createdAt), asc(watchlist.id)),
    database.select({ id: watchlistItem.id, watchlistId: watchlistItem.watchlistId, isin: watchlistItem.isin,
      issuerLabel: watchlistItem.issuerLabel, createdAt: watchlistItem.createdAt })
      .from(watchlistItem).where(eq(watchlistItem.ownerUserId, ownerUserId)).orderBy(asc(watchlistItem.createdAt), asc(watchlistItem.id)),
    database.select({ id: portfolio.id, name: portfolio.name, createdAt: portfolio.createdAt })
      .from(portfolio).where(eq(portfolio.ownerUserId, ownerUserId)).orderBy(asc(portfolio.createdAt), asc(portfolio.id)),
    database.select({ id: portfolioLot.id, portfolioId: portfolioLot.portfolioId, isin: portfolioLot.isin,
      issuerLabel: portfolioLot.issuerLabel, acquiredOn: portfolioLot.acquiredOn, quantity: portfolioLot.quantity,
      unitCostRupees: portfolioLot.unitCostRupees, createdAt: portfolioLot.createdAt })
      .from(portfolioLot).where(eq(portfolioLot.ownerUserId, ownerUserId)).orderBy(asc(portfolioLot.acquiredOn), asc(portfolioLot.id)),
    database.select({ id: portfolioLotSale.id, portfolioId: portfolioLotSale.portfolioId,
      lotId: portfolioLotSale.lotId, soldOn: portfolioLotSale.soldOn, quantity: portfolioLotSale.quantity,
      unitSalePriceRupees: portfolioLotSale.unitSalePriceRupees,
      transferExpensesRupees: portfolioLotSale.transferExpensesRupees, createdAt: portfolioLotSale.createdAt })
      .from(portfolioLotSale).where(eq(portfolioLotSale.ownerUserId, ownerUserId))
      .orderBy(asc(portfolioLotSale.soldOn), asc(portfolioLotSale.id)),
    database.select({ theme: userPreference.theme }).from(userPreference)
      .where(eq(userPreference.userId, ownerUserId)).limit(1),
  ]);
  return {
    format: "moneyfeed-user-records-v1",
    exportedAt: exportedAt.toISOString(),
    scope: "User-entered Moneyfeed records; issuer identity, holdings, prices, and tax treatment are not broker or exchange verified.",
    preferences: { theme: validTheme(preferences[0]?.theme) ? preferences[0].theme : "system" },
    watchlists: watchlists.map((list) => ({ ...list, items: watchlistItems.filter((item) => item.watchlistId === list.id)
      .map((item) => ({ id: item.id, isin: item.isin, issuerLabel: item.issuerLabel, createdAt: item.createdAt })) })),
    portfolios: portfolios.map((entry) => ({ ...entry, lots: lots.filter((lot) => lot.portfolioId === entry.id)
      .map((lot) => ({ id: lot.id, isin: lot.isin, issuerLabel: lot.issuerLabel,
        acquiredOn: lot.acquiredOn, quantity: lot.quantity, unitCostRupees: lot.unitCostRupees,
        createdAt: lot.createdAt })),
    sales: sales.filter((sale) => sale.portfolioId === entry.id)
      .map((sale) => ({ id: sale.id, lotId: sale.lotId, soldOn: sale.soldOn,
        quantity: sale.quantity, unitSalePriceRupees: sale.unitSalePriceRupees,
        transferExpensesRupees: sale.transferExpensesRupees, createdAt: sale.createdAt })) })),
  };
}
