import { and, eq } from "drizzle-orm";
import { db, dbReady } from "@backend/db";
import { portfolio, portfolioLot, portfolioLotSale } from "@backend/db/schema";
import { readBoundedJson } from "@backend/lib/bounded-json";
import { isResponse, requireUser } from "@backend/lib/require-user";
import { allowPublicRequest } from "@backend/lib/api-rate-limit";
import { trustedClientAddress } from "@backend/lib/trusted-client-address";
import { createLiveMarketProvider, getLiveProviderConfig } from "@backend/market/live-provider";
import { runPortfolioQuantAnalysis } from "@backend/quant/portfolio-analysis-service";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request): Promise<Response> {
  await dbReady;
  const config = getLiveProviderConfig();
  if (!config) {
    return Response.json(
      {
        status: "unavailable",
        reason: "Market data provider is not configured. Set MARKET_DATA_PROVIDER in .env to run live optimization.",
      },
      { status: 503, headers },
    );
  }

  const parsed = await readBoundedJson(request, 16_384);
  if (parsed.status === "too_large") {
    return Response.json({ error: "Request body is too large." }, { status: 413, headers });
  }
  if (parsed.status === "invalid" || !parsed.value || typeof parsed.value !== "object") {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400, headers });
  }

  const body = parsed.value as {
    portfolioId?: unknown;
    symbols?: unknown;
    riskPreference?: unknown;
    horizonYears?: unknown;
    maxStockWeight?: unknown;
    maxSectorWeight?: unknown;
    minMedianDailyVolumeShares?: unknown;
    returnSessions?: unknown;
  };

  if (db) {
    const address = trustedClientAddress(
      request.headers,
      process.env.AUTH_CLIENT_IP_HEADER,
      process.env.NODE_ENV === "production",
    );
    const secret = process.env.BETTER_AUTH_SECRET;
    if (address && secret && secret.length >= 32) {
      const allowed = await allowPublicRequest(db, "quant-analyze", address, secret, new Date(), 20);
      if (!allowed.allowed) {
        return Response.json(
          { error: "Too many analysis requests. Try again shortly." },
          { status: 429, headers: { ...headers, "Retry-After": String(allowed.retryAfterSeconds) } },
        );
      }
    }
  }

  const provider = createLiveMarketProvider(config);
  let symbols: string[] = [];
  let currentWeights: Record<string, number> | undefined;

  if (typeof body.portfolioId === "string" && body.portfolioId.trim()) {
    const expectedOrigin = process.env.BETTER_AUTH_URL ?? new URL(request.url).origin;
    let origin = "";
    try {
      origin = new URL(request.headers.get("origin") ?? "").origin;
    } catch {
      origin = "";
    }
    if (!origin || origin !== expectedOrigin) {
      return Response.json({ error: "Request origin is not allowed." }, { status: 403, headers });
    }
    if (!db) {
      return Response.json({ error: "Portfolio storage is not configured." }, { status: 503, headers });
    }
    const authUser = await requireUser(request);
    if (isResponse(authUser)) return authUser.response;

    const pid = body.portfolioId.trim();
    const [owned] = await db
      .select({ id: portfolio.id })
      .from(portfolio)
      .where(and(eq(portfolio.id, pid), eq(portfolio.ownerUserId, authUser.userId)));
    if (!owned) {
      return Response.json({ error: "Portfolio not found." }, { status: 404, headers });
    }

    const lots = await db
      .select()
      .from(portfolioLot)
      .where(and(eq(portfolioLot.portfolioId, pid), eq(portfolioLot.ownerUserId, authUser.userId)));
    const sales = await db
      .select()
      .from(portfolioLotSale)
      .where(and(eq(portfolioLotSale.portfolioId, pid), eq(portfolioLotSale.ownerUserId, authUser.userId)));

    const soldByLot = new Map<string, number>();
    for (const sale of sales) {
      soldByLot.set(sale.lotId, (soldByLot.get(sale.lotId) ?? 0) + sale.quantity);
    }
    const sharesByIsin = new Map<string, number>();
    for (const lot of lots) {
      const rem = lot.quantity - (soldByLot.get(lot.id) ?? 0);
      if (rem > 0) {
        sharesByIsin.set(lot.isin, (sharesByIsin.get(lot.isin) ?? 0) + rem);
      }
    }
    if (sharesByIsin.size < 2) {
      return Response.json(
        {
          status: "unavailable",
          reason: "This portfolio needs at least 2 distinct unsold holdings to run portfolio optimization and risk checks.",
        },
        { status: 400, headers },
      );
    }
    const topIsins = [...sharesByIsin.entries()].slice(0, 8);
    const resolved = await Promise.all(
      topIsins.map(async ([isin, shares]) => {
        const bundle = await provider.fetchLiveHistoryAndQuote(isin, "5d");
        return { symbol: bundle.quote.symbol, value: shares * bundle.quote.price };
      }),
    );
    const totalValue = resolved.reduce((sum, item) => sum + item.value, 0);
    symbols = resolved.map((item) => item.symbol);
    if (totalValue > 0) {
      currentWeights = {};
      for (const item of resolved) {
        currentWeights[item.symbol] = (currentWeights[item.symbol] ?? 0) + item.value / totalValue;
      }
    }
  } else if (Array.isArray(body.symbols)) {
    symbols = body.symbols.filter((item): item is string => typeof item === "string");
  }

  const riskPreference =
    body.riskPreference === "conservative" || body.riskPreference === "aggressive"
      ? body.riskPreference
      : "moderate";
  const horizonYears = body.horizonYears === 1 || body.horizonYears === 5 ? body.horizonYears : 3;
  const maxStockWeight =
    typeof body.maxStockWeight === "number" && body.maxStockWeight > 0 && body.maxStockWeight <= 1
      ? body.maxStockWeight
      : 0.4;
  const maxSectorWeight =
    typeof body.maxSectorWeight === "number" && body.maxSectorWeight > 0 && body.maxSectorWeight <= 1
      ? body.maxSectorWeight
      : 0.6;
  const minMedianDailyVolumeShares =
    typeof body.minMedianDailyVolumeShares === "number" && body.minMedianDailyVolumeShares >= 0
      ? body.minMedianDailyVolumeShares
      : 10_000;
  const returnSessions =
    typeof body.returnSessions === "number" && Number.isInteger(body.returnSessions)
      ? body.returnSessions
      : 120;

  try {
    const result = await runPortfolioQuantAnalysis(
      {
        symbols,
        currentWeights,
        riskPreference,
        horizonYears,
        maxStockWeight,
        maxSectorWeight,
        minMedianDailyVolumeShares,
        returnSessions,
      },
      {
        config,
        fetchHistory: (symbol, range) => provider.fetchLiveHistoryAndQuote(symbol, range),
      },
    );
    return Response.json(result, { status: result.status === "ready" ? 200 : 400, headers });
  } catch {
    return Response.json(
      { status: "unavailable", reason: "Could not complete quantitative analysis with upstream market history." },
      { status: 503, headers },
    );
  }
}
