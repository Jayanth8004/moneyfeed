import { and, asc, eq } from "drizzle-orm";
import type { db } from "@backend/db";
import { portfolio, portfolioLot, portfolioLotSale } from "@backend/db/schema";
import type { PortfolioLotInput } from "@backend/lib/portfolio-lot-input";

type Database = NonNullable<typeof db>;

export async function ownerHasPortfolio(database: Database, ownerUserId: string, portfolioId: string): Promise<boolean> {
  const [record] = await database.select({ id: portfolio.id }).from(portfolio)
    .where(and(eq(portfolio.id, portfolioId), eq(portfolio.ownerUserId, ownerUserId))).limit(1);
  return Boolean(record);
}

export async function listPortfolioLots(database: Database, ownerUserId: string, portfolioId: string) {
  return database.select({
    id: portfolioLot.id, portfolioId: portfolioLot.portfolioId, isin: portfolioLot.isin,
    issuerLabel: portfolioLot.issuerLabel, acquiredOn: portfolioLot.acquiredOn,
    quantity: portfolioLot.quantity, unitCostRupees: portfolioLot.unitCostRupees,
    createdAt: portfolioLot.createdAt,
  }).from(portfolioLot).where(and(eq(portfolioLot.portfolioId, portfolioId), eq(portfolioLot.ownerUserId, ownerUserId)))
    .orderBy(asc(portfolioLot.acquiredOn), asc(portfolioLot.id));
}

export async function createPortfolioLot(database: Database, ownerUserId: string, portfolioId: string, input: PortfolioLotInput) {
  const [record] = await database.insert(portfolioLot).values({
    id: crypto.randomUUID(), portfolioId, ownerUserId, ...input,
  }).returning({
    id: portfolioLot.id, portfolioId: portfolioLot.portfolioId, isin: portfolioLot.isin,
    issuerLabel: portfolioLot.issuerLabel, acquiredOn: portfolioLot.acquiredOn,
    quantity: portfolioLot.quantity, unitCostRupees: portfolioLot.unitCostRupees,
    createdAt: portfolioLot.createdAt,
  });
  return record;
}

export async function deletePortfolioLot(database: Database, ownerUserId: string, portfolioId: string, lotId: string): Promise<"deleted" | "not_found" | "has_sales"> {
  return database.transaction(async (transaction) => {
    const [lot] = await transaction.select({ id: portfolioLot.id }).from(portfolioLot)
      .where(and(eq(portfolioLot.id, lotId), eq(portfolioLot.portfolioId, portfolioId),
        eq(portfolioLot.ownerUserId, ownerUserId))).for("update");
    if (!lot) return "not_found";
    const [sale] = await transaction.select({ id: portfolioLotSale.id }).from(portfolioLotSale)
      .where(eq(portfolioLotSale.lotId, lotId)).limit(1);
    if (sale) return "has_sales";
    await transaction.delete(portfolioLot).where(eq(portfolioLot.id, lotId));
    return "deleted";
  });
}
