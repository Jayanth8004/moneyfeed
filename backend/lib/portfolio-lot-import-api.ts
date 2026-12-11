import type { db } from "@backend/db";
import { portfolio, portfolioLot } from "@backend/db/schema";
import { and, eq } from "drizzle-orm";
import { parsePortfolioLotInput } from "./portfolio-lot-input";
import { PORTFOLIO_CSV_MAX_ROWS } from "./portfolio-csv";
import { ownerHasPortfolio } from "./portfolio-lots";
import { readBoundedJson } from "./bounded-json";

type Database = NonNullable<typeof db>;
type UserResult = { userId: string } | { response: Response };
const headers = { "Cache-Control": "no-store" };

export function createPortfolioLotImportApi(options: {
  database: Database | null;
  expectedOrigin: string;
  resolveUser: (request: Request) => Promise<UserResult>;
  today?: () => string;
}) {
  async function POST(request: Request, portfolioId: string): Promise<Response> {
    if (request.headers.get("origin") !== options.expectedOrigin)
      return Response.json({ error: "Request origin is not allowed." }, { status: 403, headers });
    if (!options.database)
      return Response.json({ error: "Storage is not configured yet." }, { status: 503, headers });
    try {
      const user = await options.resolveUser(request);
      if ("response" in user) return user.response;
      if (!await ownerHasPortfolio(options.database, user.userId, portfolioId))
        return Response.json({ error: "Portfolio not found." }, { status: 404, headers });
      const parsed = await readBoundedJson(request, 100_000);
      if (parsed.status === "too_large") return Response.json({ error: "Import is too large." }, { status: 413, headers });
      if (parsed.status === "invalid") return Response.json({ error: "Request body must be valid JSON." }, { status: 400, headers });
      const body = parsed.value;
      const candidates = body && typeof body === "object" && "rows" in body ? body.rows : null;
      if (!Array.isArray(candidates) || candidates.length < 1 || candidates.length > PORTFOLIO_CSV_MAX_ROWS)
        return Response.json({ error: "Import between 1 and 100 purchase lots." }, { status: 400, headers });
      const today = (options.today ?? (() => new Date().toISOString().slice(0, 10)))();
      const rows = candidates.map((item) => parsePortfolioLotInput(item, today));
      const badIndex = rows.findIndex((item) => item === null);
      if (badIndex >= 0) return Response.json({ error: `Row ${badIndex + 1} has invalid purchase-lot data.` }, { status: 400, headers });
      const keys = rows.map((item) => JSON.stringify(item));
      if (new Set(keys).size !== keys.length)
        return Response.json({ error: "Import contains identical purchase lots. Resolve duplicates first." }, { status: 400, headers });
      const outcome = await options.database.transaction(async (transaction) => {
        const [owned] = await transaction.select({ id: portfolio.id }).from(portfolio)
          .where(and(eq(portfolio.id, portfolioId), eq(portfolio.ownerUserId, user.userId))).for("update");
        if (!owned) return null;
        const existing = await transaction.select({ isin: portfolioLot.isin, issuerLabel: portfolioLot.issuerLabel,
          acquiredOn: portfolioLot.acquiredOn, quantity: portfolioLot.quantity,
          unitCostRupees: portfolioLot.unitCostRupees }).from(portfolioLot)
          .where(and(eq(portfolioLot.portfolioId, portfolioId), eq(portfolioLot.ownerUserId, user.userId)));
        const existingKeys = new Set(existing.map((item) => JSON.stringify(item)));
        if (keys.some((key) => existingKeys.has(key))) return "duplicate" as const;
        await transaction.insert(portfolioLot).values(rows.map((item) => ({
          ...item!, id: crypto.randomUUID(), portfolioId, ownerUserId: user.userId,
        })));
        return "created" as const;
      });
      if (outcome === null) return Response.json({ error: "Portfolio not found." }, { status: 404, headers });
      if (outcome === "duplicate") return Response.json({ error: "An identical lot is already recorded. Review the CSV before importing again." }, { status: 409, headers });
      return Response.json({ imported: rows.length }, { status: 201, headers });
    } catch {
      return Response.json({ error: "Could not import purchase lots." }, { status: 500, headers });
    }
  }
  return { POST };
}
