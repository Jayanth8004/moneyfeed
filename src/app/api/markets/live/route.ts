import { db, dbReady } from "@backend/db";
import { allowPublicRequest } from "@backend/lib/api-rate-limit";
import { trustedClientAddress } from "@backend/lib/trusted-client-address";
import { withTtlCache } from "@backend/lib/ttl-cache";
import { createLiveMarketProvider, getLiveProviderConfig } from "@backend/market/live-provider";
import { calculateTechnicalFeatures } from "@backend/quant/technical-features";
import { fetchLiveStockNews } from "@backend/news/live-rss";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };

const RANGE_OPTIONS = new Set(["5d", "1mo", "3mo", "6mo", "1y", "2y"]);

export async function GET(request: Request): Promise<Response> {
  await dbReady;
  const config = getLiveProviderConfig();
  if (!config) {
    return Response.json(
      { status: "unavailable", reason: "Live market feed is not configured. Set MARKET_DATA_PROVIDER in .env." },
      { status: 503, headers },
    );
  }

  const address = trustedClientAddress(
    request.headers,
    process.env.AUTH_CLIENT_IP_HEADER,
    process.env.NODE_ENV === "production",
  );
  const secret = process.env.BETTER_AUTH_SECRET;
  if (db) {
    if (!address || !secret || secret.length < 32) {
      return Response.json(
        { status: "unavailable", reason: "Market feed is temporarily unavailable." },
        { status: 503, headers },
      );
    }
    const allowed = await allowPublicRequest(db, "market-live", address, secret, new Date(), 90);
    if (!allowed.allowed) {
      return Response.json(
        { error: "Too many market requests. Try again shortly." },
        { status: 429, headers: { ...headers, "Retry-After": String(allowed.retryAfterSeconds) } },
      );
    }
  } else if (process.env.NODE_ENV === "production") {
    return Response.json(
      { status: "unavailable", reason: "Market feed is not configured for production." },
      { status: 503, headers },
    );
  }

  const params = new URL(request.url).searchParams;
  const provider = createLiveMarketProvider(config);

  try {
    if (params.get("pulse") === "1") {
      const items = await provider.fetchMarketPulse();
      return Response.json(
        {
          status: items.length > 0 ? "ready" : "unavailable",
          provider: config.provider,
          isDemoMode: config.provider === "yahoo_demo" || config.provider === "yfinance",
          items,
        },
        { status: items.length > 0 ? 200 : 503, headers },
      );
    }

    const symbolsParam = params.get("symbols");
    if (symbolsParam) {
      const list = symbolsParam
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 20);
      if (list.length === 0) {
        return Response.json({ error: "Provide at least one symbol or ISIN." }, { status: 400, headers });
      }
      const includeSparkline = params.get("sparkline") === "1";
      const batchRange = includeSparkline ? "1mo" : "5d";
      const results = await Promise.allSettled(
        list.map((symbol) => provider.fetchLiveHistoryAndQuote(symbol, batchRange)),
      );
      const quotes = results.map((entry, idx) =>
        entry.status === "fulfilled"
          ? {
              query: list[idx],
              status: "ready" as const,
              quote: entry.value.quote,
              sparkline: includeSparkline ? entry.value.bars.slice(-22).map((b) => Number(b.close)) : undefined,
            }
          : { query: list[idx], status: "unavailable" as const, reason: "Quote unavailable" },
      );
      return Response.json(
        { status: "ready", provider: config.provider, isDemoMode: config.provider === "yahoo_demo" || config.provider === "yfinance", quotes },
        { headers },
      );
    }

    const symbol = params.get("symbol")?.trim();
    if (!symbol) {
      return Response.json({ error: "Specify symbol, symbols, or pulse=1." }, { status: 400, headers });
    }
    const rawRange = params.get("range") ?? "1y";
    const range = (RANGE_OPTIONS.has(rawRange) ? rawRange : "1y") as "5d" | "1mo" | "3mo" | "6mo" | "1y" | "2y";
    const includeHistory = params.get("history") === "1";
    const includeNews = includeHistory && params.get("news") !== "0";

    const [bundle, news] = await Promise.all([
      provider.fetchLiveHistoryAndQuote(symbol, includeHistory ? range : "5d"),
      includeNews
        ? withTtlCache(`news-stock:${symbol.toUpperCase()}`, 120_000, true, () =>
            fetchLiveStockNews(symbol, fetch, 5),
          )
        : Promise.resolve([]),
    ]);
    let technicals = null;
    if (includeHistory && bundle.bars.length >= 2) {
      // Set cutoff to tomorrow in UTC so today's completed bar or latest prior bars evaluate cleanly.
      const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) + "T23:59:59.000Z";
      const featureResult = calculateTechnicalFeatures({
        bars: bundle.bars,
        cutoff: tomorrow,
        providerInstrumentId: bundle.quote.symbol,
      });
      if (featureResult.status === "ready") {
        technicals = featureResult.features;
      }
    }

    return Response.json(
      {
        status: "ready",
        quote: bundle.quote,
        history: includeHistory
          ? bundle.bars.map((bar) => ({
              tradingDate: bar.tradingDate,
              open: bar.open,
              high: bar.high,
              low: bar.low,
              close: bar.close,
              volume: bar.volume,
              adjustmentBasis: bar.adjustmentBasis,
            }))
          : [],
        technicals,
        news,
      },
      { headers },
    );
  } catch {
    return Response.json(
      { status: "unavailable", reason: "Live market quote is temporarily unavailable." },
      { status: 503, headers },
    );
  }
}
