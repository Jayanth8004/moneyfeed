import type { db } from "@backend/db";
import { ownerHasPortfolio } from "@backend/lib/portfolio-lots";
import { createPortfolioSale, deletePortfolioSale, listPortfolioSales } from "@backend/lib/portfolio-sales";
import { parsePortfolioSaleInput } from "@backend/lib/portfolio-sale-input";
import { readBoundedJson } from "@backend/lib/bounded-json";

type Database = NonNullable<typeof db>;
type UserResult = { userId: string } | { response: Response };
const headers = { "Cache-Control": "no-store" };

function sameOrigin(request: Request, expectedOrigin: string): boolean {
  try { return new URL(request.headers.get("origin") ?? "").origin === expectedOrigin; }
  catch { return false; }
}

export function createPortfolioSaleApi(options: {
  database: Database | null;
  expectedOrigin: string;
  resolveUser: (request: Request) => Promise<UserResult>;
  today?: () => string;
}) {
  async function context(request: Request, portfolioId: string): Promise<{ userId: string } | { response: Response }> {
    if (!options.database) return { response: Response.json({ error: "Storage is not configured yet." }, { status: 503, headers }) };
    const user = await options.resolveUser(request);
    if ("response" in user) return user;
    if (!await ownerHasPortfolio(options.database, user.userId, portfolioId)) {
      return { response: Response.json({ error: "Portfolio not found." }, { status: 404, headers }) };
    }
    return user;
  }

  async function GET(request: Request, portfolioId: string): Promise<Response> {
    try {
      const user = await context(request, portfolioId);
      if ("response" in user) return user.response;
      return Response.json({ sales: await listPortfolioSales(options.database!, user.userId, portfolioId) }, { headers });
    } catch {
      return Response.json({ error: "Sales are temporarily unavailable." }, { status: 500, headers });
    }
  }

  async function POST(request: Request, portfolioId: string): Promise<Response> {
    if (!sameOrigin(request, options.expectedOrigin)) {
      return Response.json({ error: "Request origin is not allowed." }, { status: 403, headers });
    }
    try {
      const user = await context(request, portfolioId);
      if ("response" in user) return user.response;
      const parsed = await readBoundedJson(request, 16_384);
      if (parsed.status === "too_large") return Response.json({ error: "Request body is too large." }, { status: 413, headers });
      if (parsed.status === "invalid") {
        return Response.json({ error: "Request body must be valid JSON." }, { status: 400, headers });
      }
      const body = parsed.value;
      const input = parsePortfolioSaleInput(body, (options.today ?? (() => new Date().toISOString().slice(0, 10)))());
      if (!input) return Response.json({ error: "Check the sale date, share count, proceeds, and expenses." }, { status: 400, headers });
      const result = await createPortfolioSale(options.database!, user.userId, portfolioId, input);
      if (result.status !== "created") {
        const message = result.status === "not_found" ? "Purchase lot not found." :
          result.status === "invalid_date" ? "Sale date cannot precede acquisition." : "The sale exceeds unsold shares in this lot.";
        return Response.json({ error: message }, { status: result.status === "not_found" ? 404 : 400, headers });
      }
      return Response.json({ saleId: result.id }, { status: 201, headers });
    } catch {
      return Response.json({ error: "Could not save this sale." }, { status: 500, headers });
    }
  }

  async function DELETE(request: Request, portfolioId: string): Promise<Response> {
    if (!sameOrigin(request, options.expectedOrigin)) {
      return Response.json({ error: "Request origin is not allowed." }, { status: 403, headers });
    }
    try {
      const user = await context(request, portfolioId);
      if ("response" in user) return user.response;
      const parsed = await readBoundedJson(request, 16_384);
      if (parsed.status === "too_large") return Response.json({ error: "Request body is too large." }, { status: 413, headers });
      if (parsed.status === "invalid") {
        return Response.json({ error: "Request body must be valid JSON." }, { status: 400, headers });
      }
      const body = parsed.value;
      const saleId = body && typeof body === "object" && "saleId" in body ? body.saleId : null;
      if (typeof saleId !== "string" || !/^[0-9a-f-]{36}$/i.test(saleId)) {
        return Response.json({ error: "A valid sale ID is required." }, { status: 400, headers });
      }
      if (!await deletePortfolioSale(options.database!, user.userId, portfolioId, saleId)) {
        return Response.json({ error: "Sale not found." }, { status: 404, headers });
      }
      return Response.json({ deleted: true }, { headers });
    } catch {
      return Response.json({ error: "Could not remove this sale." }, { status: 500, headers });
    }
  }

  return { GET, POST, DELETE };
}
