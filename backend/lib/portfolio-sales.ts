import { and, asc, eq, sql } from "drizzle-orm";
import type { db } from "@backend/db";
import { portfolioLot, portfolioLotSale } from "@backend/db/schema";
import type { PortfolioSaleInput } from "@backend/lib/portfolio-sale-input";

type Database = NonNullable<typeof db>;

function paise(value: string): bigint {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function rupees(value: bigint): string {
  const sign = value < 0n ? "-" : "";
  const absolute = value < 0n ? -value : value;
  return `${sign}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}

export async function listPortfolioSales(database: Database, ownerUserId: string, portfolioId: string) {
  const rows = await database.select({
    id: portfolioLotSale.id, lotId: portfolioLotSale.lotId, soldOn: portfolioLotSale.soldOn,
    quantity: portfolioLotSale.quantity, unitSalePriceRupees: portfolioLotSale.unitSalePriceRupees,
    transferExpensesRupees: portfolioLotSale.transferExpensesRupees,
    issuerLabel: portfolioLot.issuerLabel, isin: portfolioLot.isin,
    acquiredOn: portfolioLot.acquiredOn, unitCostRupees: portfolioLot.unitCostRupees,
  }).from(portfolioLotSale).innerJoin(portfolioLot, eq(portfolioLotSale.lotId, portfolioLot.id))
    .where(and(eq(portfolioLotSale.ownerUserId, ownerUserId), eq(portfolioLotSale.portfolioId, portfolioId)))
    .orderBy(asc(portfolioLotSale.soldOn), asc(portfolioLotSale.id));
  return rows.map((row) => ({ ...row,
    gainBeforeTaxRupees: rupees((paise(row.unitSalePriceRupees) - paise(row.unitCostRupees)) * BigInt(row.quantity)
      - paise(row.transferExpensesRupees)),
  }));
}

export async function createPortfolioSale(database: Database, ownerUserId: string, portfolioId: string,
  input: PortfolioSaleInput): Promise<{ status: "created"; id: string } | { status: "not_found" | "invalid_date" | "insufficient_shares" }> {
  return database.transaction(async (transaction) => {
    const [lot] = await transaction.select({ id: portfolioLot.id, acquiredOn: portfolioLot.acquiredOn,
      quantity: portfolioLot.quantity }).from(portfolioLot).where(and(eq(portfolioLot.id, input.lotId),
      eq(portfolioLot.portfolioId, portfolioId), eq(portfolioLot.ownerUserId, ownerUserId))).for("update");
    if (!lot) return { status: "not_found" };
    if (input.soldOn < lot.acquiredOn) return { status: "invalid_date" };
    const [used] = await transaction.select({ count: sql<string>`coalesce(sum(${portfolioLotSale.quantity}), 0)::text` })
      .from(portfolioLotSale).where(eq(portfolioLotSale.lotId, lot.id));
    if (BigInt(used.count) + BigInt(input.quantity) > BigInt(lot.quantity)) return { status: "insufficient_shares" };
    const id = crypto.randomUUID();
    await transaction.insert(portfolioLotSale).values({ id, ownerUserId, portfolioId, ...input });
    return { status: "created", id };
  });
}

export async function deletePortfolioSale(database: Database, ownerUserId: string, portfolioId: string, saleId: string): Promise<boolean> {
  const removed = await database.delete(portfolioLotSale).where(and(eq(portfolioLotSale.id, saleId),
    eq(portfolioLotSale.ownerUserId, ownerUserId), eq(portfolioLotSale.portfolioId, portfolioId)))
    .returning({ id: portfolioLotSale.id });
  return removed.length > 0;
}
