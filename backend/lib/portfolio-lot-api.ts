import type { db } from "@backend/db";
import { createPortfolioLot, deletePortfolioLot, listPortfolioLots, ownerHasPortfolio } from "@backend/lib/portfolio-lots";
import { parsePortfolioLotInput } from "@backend/lib/portfolio-lot-input";
import { databaseErrorCode } from "@backend/lib/collection-guards";
import { readBoundedJson } from "@backend/lib/bounded-json";

type Database = NonNullable<typeof db>;
type UserResult = { userId: string } | { response: Response };
const headers = { "Cache-Control": "no-store" };

function sameOrigin(request: Request, expectedOrigin: string): boolean {
  try { return new URL(request.headers.get("origin") ?? "").origin === expectedOrigin; }
  catch { return false; }
}

export function createPortfolioLotApi(options: {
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
      return Response.json({ lots: await listPortfolioLots(options.database!, user.userId, portfolioId) }, { headers });
    } catch {
      return Response.json({ error: "Holdings are temporarily unavailable." }, { status: 500, headers });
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
      const input = parsePortfolioLotInput(body, (options.today ?? (() => new Date().toISOString().slice(0, 10)))());
      if (!input) return Response.json({ error: "Check the ISIN, issuer, date, quantity, and cost." }, { status: 400, headers });
      const lot = await createPortfolioLot(options.database!, user.userId, portfolioId, input);
      return Response.json({ lot }, { status: 201, headers });
    } catch {
      return Response.json({ error: "Could not save this holding." }, { status: 500, headers });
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
      const lotId = body && typeof body === "object" && "lotId" in body ? body.lotId : null;
      if (typeof lotId !== "string" || !/^[0-9a-f-]{36}$/i.test(lotId)) {
        return Response.json({ error: "A valid holding ID is required." }, { status: 400, headers });
      }
      const outcome = await deletePortfolioLot(options.database!, user.userId, portfolioId, lotId);
      if (outcome === "has_sales") {
        return Response.json({ error: "Remove the recorded sales before deleting this purchase lot." }, { status: 409, headers });
      }
      if (outcome === "not_found") {
        return Response.json({ error: "Holding not found." }, { status: 404, headers });
      }
      return Response.json({ deleted: true }, { headers });
    } catch (error) {
      if (databaseErrorCode(error) === "23503") {
        return Response.json({ error: "Remove the recorded sales before deleting this purchase lot." }, { status: 409, headers });
      }
      return Response.json({ error: "Could not remove this holding." }, { status: 500, headers });
    }
  }

  return { GET, POST, DELETE };
}
