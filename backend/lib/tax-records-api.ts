import { and, eq } from "drizzle-orm";
import type { db } from "@backend/db";
import { portfolio, portfolioLot, portfolioLotSale } from "@backend/db/schema";
import { summarizeRecordedSales } from "@backend/tax/recorded-sale-summary";

type Database = NonNullable<typeof db>;
type UserResult = { userId: string } | { response: Response };
const headers = { "Cache-Control": "no-store" };

function paise(value: string): bigint {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function rupees(value: bigint): string {
  const absolute = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}

export function createTaxRecordsApi(options: {
  database: Database | null;
  resolveUser: (request: Request) => Promise<UserResult>;
}) {
  async function GET(request: Request): Promise<Response> {
    if (!options.database) return Response.json({ error: "Storage is not configured yet." }, { status: 503, headers });
    try {
      const user = await options.resolveUser(request);
      if ("response" in user) return user.response;
      const sales = await options.database.select({
        acquiredOn: portfolioLot.acquiredOn, soldOn: portfolioLotSale.soldOn, quantity: portfolioLotSale.quantity,
        unitSalePriceRupees: portfolioLotSale.unitSalePriceRupees,
        transferExpensesRupees: portfolioLotSale.transferExpensesRupees,
        unitCostRupees: portfolioLot.unitCostRupees,
      }).from(portfolioLotSale)
        .innerJoin(portfolioLot, and(eq(portfolioLotSale.lotId, portfolioLot.id),
          eq(portfolioLotSale.portfolioId, portfolioLot.portfolioId),
          eq(portfolioLotSale.ownerUserId, portfolioLot.ownerUserId)))
        .innerJoin(portfolio, and(eq(portfolioLotSale.portfolioId, portfolio.id),
          eq(portfolioLotSale.ownerUserId, portfolio.ownerUserId)))
        .where(eq(portfolioLotSale.ownerUserId, user.userId));
      const summary = summarizeRecordedSales(sales.map((sale) => ({
        acquiredOn: sale.acquiredOn,
        soldOn: sale.soldOn,
        gainBeforeTaxRupees: rupees((paise(sale.unitSalePriceRupees) - paise(sale.unitCostRupees)) * BigInt(sale.quantity)
          - paise(sale.transferExpensesRupees)),
      })));
      if (summary.status !== "ready") return Response.json({ error: "Recorded sales need review." }, { status: 503, headers });
      return Response.json({ years: summary.years, scope: "moneyfeed_recorded_sales_only" }, { headers });
    } catch {
      return Response.json({ error: "Recorded sales are temporarily unavailable." }, { status: 500, headers });
    }
  }
  return { GET };
}
