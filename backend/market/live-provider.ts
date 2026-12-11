import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { withTtlCache } from "@backend/lib/ttl-cache";
import {
  validateDailyBars,
  type DailyBar,
  type DailyBarInput,
  type MarketDataLicense,
} from "@backend/market/market-data";

const execFileAsync = promisify(execFile);

export type LiveProviderId = "yahoo_demo" | "yfinance" | "twelvedata" | "indianapi";

export type LiveProviderConfig = {
  provider: LiveProviderId;
  apiKey?: string;
};

export type LiveSearchMatch = {
  securityId: string;
  symbol: string;
  companyName: string;
  isin: string | null;
  sector: string | null;
  industry: string | null;
  provider: string;
  retrievedAt: string;
  isDemoMode: boolean;
};

export type LiveQuote = {
  symbol: string;
  companyName: string;
  exchange: "NSE";
  currency: "INR";
  sector: string | null;
  industry: string | null;
  price: number;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  open: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  volume: number | null;
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
  marketState: string;
  marketTime: string | null;
  retrievedAt: string;
  provider: LiveProviderId;
  sourceAgreementId: string;
  isDemoMode: boolean;
};

export type MarketPulseItem = {
  id: string;
  label: string;
  price: number;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  marketState: string;
  retrievedAt: string;
  sparkline?: number[];
};

export type LiveHistoryBundle = {
  quote: LiveQuote;
  bars: DailyBar[];
  license: MarketDataLicense;
};

const ISIN_PATTERN = /^IN[A-Z0-9]{9}[0-9]$/;
const SYMBOL_PATTERN = /^\^?[A-Z0-9&._-]{1,24}$/;

const INDEX_LIST = [
  {
    id: "^NSEI",
    label: "NIFTY 50",
    aliases: ["^NSEI", "NIFTY", "NIFTY50", "NIFTY 50", "NIFTY_50"],
    sector: "Benchmark Index",
    industry: "NSE Large Cap Index",
  },
  {
    id: "^NSEBANK",
    label: "NIFTY BANK",
    aliases: ["^NSEBANK", "NIFTYBANK", "BANKNIFTY", "NIFTY BANK", "BANK NIFTY"],
    sector: "Banking Index",
    industry: "NSE Banking Index",
  },
  {
    id: "^BSESN",
    label: "BSE SENSEX",
    aliases: ["^BSESN", "SENSEX", "BSESENSEX", "BSE SENSEX"],
    sector: "Benchmark Index",
    industry: "BSE 30 Index",
  },
  {
    id: "^INDIAVIX",
    label: "INDIA VIX",
    aliases: ["^INDIAVIX", "INDIAVIX", "INDIA VIX", "VIX"],
    sector: "Volatility Index",
    industry: "Implied Volatility Index",
  },
] as const;

function findIndexInfo(raw: string) {
  const upper = raw.trim().toUpperCase().replace(/\s+/g, " ");
  return INDEX_LIST.find((entry) => entry.aliases.some((alias) => alias === upper)) ?? null;
}

export function getLiveProviderConfig(env: NodeJS.ProcessEnv = process.env): LiveProviderConfig | null {
  const raw = env.MARKET_DATA_PROVIDER?.trim().toLowerCase();
  if (!raw) return null;
  if (raw === "yahoo_demo" || raw === "yfinance") {
    return { provider: raw };
  }
  if (raw === "twelvedata" || raw === "indianapi") {
    const apiKey = env.MARKET_DATA_API_KEY?.trim();
    if (!apiKey) return null;
    return { provider: raw, apiKey };
  }
  return null;
}

export function buildProviderLicense(config: LiveProviderConfig, asOfDate: string): MarketDataLicense {
  const effectiveFrom = new Date(Date.parse(`${asOfDate}T00:00:00.000Z`) - 800 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const agreementId =
    config.provider === "yfinance"
      ? "DEMO-PERSONAL-YFINANCE-NSE-V1"
      : config.provider === "yahoo_demo"
        ? "DEMO-PERSONAL-YAHOO-NSE-V1"
        : config.provider === "twelvedata"
          ? "CONFIGURED-TWELVEDATA-NSE-V1"
          : "CONFIGURED-INDIANAPI-NSE-V1";

  return {
    agreementId,
    provider: config.provider,
    exchanges: ["NSE"],
    permittedFields: ["security_master", "daily_ohlcv"],
    displayToUsers: true,
    redistribution: true,
    historicalResearch: true,
    modelTraining: false,
    effectiveFrom,
    expiresOn: null,
    historicalDataFrom: effectiveFrom,
    retentionDays: 1095,
    verifiedBy:
      config.provider === "yahoo_demo" || config.provider === "yfinance"
        ? "local-demo-config"
        : "configured-api-key",
    verifiedAt: new Date().toISOString(),
  };
}

function normalizeSymbol(raw: string): string {
  return raw.trim().toUpperCase().replace(/\.NS$/i, "").replace(/:NSE$/i, "");
}

function formatNumberDecimal(value: number, decimals = 4): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  return value.toFixed(decimals).replace(/\.?0+$/, "");
}

type FetchLike = typeof fetch;

const DEFAULT_HEADERS = {
  "user-agent": "Mozilla/5.0 (compatible; Moneyfeed/1.0)",
  accept: "application/json",
};

function currentQuoteTtlMs(): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const weekday = parts.find((p) => p.type === "weekday")?.value ?? "";
  if (weekday === "Sat" || weekday === "Sun") return 25_000;
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  const mins = hour * 60 + minute;
  return mins >= 9 * 60 && mins <= 15 * 60 + 40 ? 10_000 : 25_000;
}

export function createLiveMarketProvider(
  config: LiveProviderConfig,
  fetchImpl: FetchLike = fetch,
  nowFn: () => Date = () => new Date(),
) {
  const useCache = fetchImpl === fetch;
  async function fetchJson(url: string, headers: Record<string, string> = DEFAULT_HEADERS): Promise<unknown> {
    const response = await fetchImpl(url, {
      headers,
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(`Upstream market provider HTTP ${response.status}`);
    }
    return response.json();
  }

  async function runYfinancePython<T>(args: string[]): Promise<T | null> {
    const scriptPath = join(/*turbopackIgnore: true*/ process.cwd(), "backend", "python", "yfinance_fetch.py");
    if (!existsSync(scriptPath)) return null;
    const candidates = [
      process.env.PYTHON_EXECUTABLE?.trim(),
      process.env.LOCALAPPDATA
        ? join(/*turbopackIgnore: true*/ process.env.LOCALAPPDATA, "Programs", "Python", "Python313", "python.exe")
        : null,
      "python",
      "python3",
    ].filter((v): v is string => Boolean(v));

    for (const py of candidates) {
      if ((py.includes("\\") || py.includes("/")) && !existsSync(py)) continue;
      try {
        const { stdout } = await execFileAsync(py, [scriptPath, ...args], {
          timeout: 15_000,
          windowsHide: true,
        });
        return JSON.parse(stdout) as T;
      } catch {
        // Try next candidate or fall back cleanly to HTTP adapter.
      }
    }
    return null;
  }

  async function yahooSearch(query: string): Promise<LiveSearchMatch[]> {
    const clean = query.trim();
    if (clean.length < 2 || clean.length > 80) return [];
    const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(clean)}&quotesCount=25&newsCount=0`;
    const data = await fetchJson(url) as {
      quotes?: Array<{
        exchange?: string;
        quoteType?: string;
        symbol?: string;
        shortname?: string;
        longname?: string;
        sector?: string;
        industry?: string;
      }>;
    };
    const retrievedAt = nowFn().toISOString();
    const isinHint = ISIN_PATTERN.test(clean.toUpperCase()) ? clean.toUpperCase() : null;
    const seen = new Set<string>();
    const matches: LiveSearchMatch[] = [];

    for (const item of data.quotes ?? []) {
      if (item.exchange !== "NSI" || item.quoteType !== "EQUITY" || !item.symbol) continue;
      const symbol = normalizeSymbol(item.symbol);
      if (!SYMBOL_PATTERN.test(symbol) || seen.has(symbol)) continue;
      seen.add(symbol);
      matches.push({
        securityId: symbol,
        symbol,
        companyName: item.longname?.trim() || item.shortname?.trim() || symbol,
        isin: isinHint,
        sector: item.sector?.trim() || null,
        industry: item.industry?.trim() || null,
        provider: config.provider,
        retrievedAt,
        isDemoMode: config.provider === "yahoo_demo",
      });
    }
    return matches.slice(0, 20);
  }

  async function twelvedataSearch(query: string): Promise<LiveSearchMatch[]> {
    const clean = query.trim();
    if (clean.length < 2 || clean.length > 80 || !config.apiKey) return [];
    const url = `https://api.twelvedata.com/symbol_search?symbol=${encodeURIComponent(clean)}&exchange=NSE&apikey=${encodeURIComponent(config.apiKey)}`;
    const payload = await fetchJson(url) as {
      data?: Array<{ symbol?: string; instrument_name?: string; exchange?: string; instrument_type?: string }>;
    };
    const retrievedAt = nowFn().toISOString();
    const matches: LiveSearchMatch[] = [];
    const seen = new Set<string>();
    for (const row of payload.data ?? []) {
      if (row.exchange?.toUpperCase() !== "NSE" || !row.symbol) continue;
      const symbol = normalizeSymbol(row.symbol);
      if (seen.has(symbol)) continue;
      seen.add(symbol);
      matches.push({
        securityId: symbol,
        symbol,
        companyName: row.instrument_name?.trim() || symbol,
        isin: ISIN_PATTERN.test(clean.toUpperCase()) ? clean.toUpperCase() : null,
        sector: null,
        industry: null,
        provider: config.provider,
        retrievedAt,
        isDemoMode: false,
      });
    }
    return matches.slice(0, 20);
  }

  async function resolveSymbol(symbolOrIsin: string): Promise<{
    symbol: string;
    yahooTicker: string;
    isIndex: boolean;
    companyName: string | null;
    sector: string | null;
    industry: string | null;
  }> {
    const cleaned = symbolOrIsin.trim().toUpperCase();
    const indexInfo = findIndexInfo(cleaned);
    if (indexInfo) {
      return {
        symbol: indexInfo.id,
        yahooTicker: indexInfo.id,
        isIndex: true,
        companyName: indexInfo.label,
        sector: indexInfo.sector,
        industry: indexInfo.industry,
      };
    }
    if (ISIN_PATTERN.test(cleaned)) {
      const results = await searchSecurities(cleaned);
      if (results.length > 0) {
        return {
          symbol: results[0].symbol,
          yahooTicker: `${results[0].symbol}.NS`,
          isIndex: false,
          companyName: results[0].companyName,
          sector: results[0].sector,
          industry: results[0].industry,
        };
      }
      throw new Error(`Could not resolve ISIN ${cleaned} to an active NSE symbol.`);
    }
    const symbol = normalizeSymbol(cleaned);
    if (!SYMBOL_PATTERN.test(symbol)) {
      throw new Error("Invalid NSE symbol.");
    }
    const isIndex = symbol.startsWith("^");
    return {
      symbol,
      yahooTicker: isIndex ? symbol : `${symbol}.NS`,
      isIndex,
      companyName: null,
      sector: null,
      industry: null,
    };
  }

  async function yahooChart(yahooTicker: string, range: "5d" | "1mo" | "3mo" | "6mo" | "1y" | "2y") {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooTicker)}?range=${range}&interval=1d&includeAdjustedClose=true`;
    const payload = await fetchJson(url) as {
      chart?: {
        result?: Array<{
          meta?: {
            symbol?: string;
            longName?: string;
            shortName?: string;
            currency?: string;
            regularMarketPrice?: number;
            regularMarketChangePercent?: number;
            chartPreviousClose?: number;
            previousClose?: number;
            regularMarketDayHigh?: number;
            regularMarketDayLow?: number;
            regularMarketVolume?: number;
            fiftyTwoWeekHigh?: number;
            fiftyTwoWeekLow?: number;
            regularMarketTime?: number;
            marketState?: string;
          };
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              open?: Array<number | null>;
              high?: Array<number | null>;
              low?: Array<number | null>;
              close?: Array<number | null>;
              volume?: Array<number | null>;
            }>;
            adjclose?: Array<{ adjclose?: Array<number | null> }>;
          };
        }>;
        error?: { description?: string } | null;
      };
    };
    const result = payload.chart?.result?.[0];
    if (!result?.meta || !Number.isFinite(result.meta.regularMarketPrice)) {
      throw new Error(payload.chart?.error?.description || "Market quote unavailable.");
    }
    return result;
  }

  async function fetchLiveHistoryAndQuote(
    symbolOrIsin: string,
    range: "5d" | "1mo" | "3mo" | "6mo" | "1y" | "2y" = "1y",
  ): Promise<LiveHistoryBundle> {
    return withTtlCache(
      `market:${config.provider}:${symbolOrIsin.trim().toUpperCase()}:${range}`,
      currentQuoteTtlMs(),
      useCache,
      () => fetchLiveHistoryAndQuoteUncached(symbolOrIsin, range),
    );
  }

  async function fetchLiveHistoryAndQuoteUncached(
    symbolOrIsin: string,
    range: "5d" | "1mo" | "3mo" | "6mo" | "1y" | "2y" = "1y",
  ): Promise<LiveHistoryBundle> {
    const resolved = await resolveSymbol(symbolOrIsin);
    const now = nowFn();
    const retrievedAt = now.toISOString();
    const asOfDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
    const license = buildProviderLicense(config, asOfDate);

    if (config.provider === "twelvedata" && config.apiKey) {
      const [quoteRes, seriesRes] = await Promise.all([
        fetchJson(`https://api.twelvedata.com/quote?symbol=${encodeURIComponent(resolved.symbol)}&exchange=NSE&apikey=${encodeURIComponent(config.apiKey)}`) as Promise<{
          symbol?: string;
          name?: string;
          open?: string;
          high?: string;
          low?: string;
          close?: string;
          previous_close?: string;
          change?: string;
          percent_change?: string;
          volume?: string;
          fifty_two_week?: { high?: string; low?: string };
          is_market_open?: boolean;
          datetime?: string;
          status?: string;
        }>,
        fetchJson(`https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(resolved.symbol)}&exchange=NSE&interval=1day&outputsize=260&apikey=${encodeURIComponent(config.apiKey)}`) as Promise<{
          values?: Array<{ datetime: string; open: string; high: string; low: string; close: string; volume?: string }>;
        }>,
      ]);
      const price = Number(quoteRes.close);
      if (!Number.isFinite(price) || price <= 0) {
        throw new Error("Twelve Data quote unavailable.");
      }
      const prevClose = Number(quoteRes.previous_close);
      const barInputs: DailyBarInput[] = (seriesRes.values ?? [])
        .map((row) => ({
          providerInstrumentId: resolved.symbol,
          tradingDate: row.datetime.slice(0, 10),
          open: formatNumberDecimal(Number(row.open)),
          high: formatNumberDecimal(Number(row.high)),
          low: formatNumberDecimal(Number(row.low)),
          close: formatNumberDecimal(Number(row.close)),
          volume: String(Math.max(0, Math.round(Number(row.volume ?? 0)))),
          currency: "INR",
        }))
        .sort((a, b) => a.tradingDate.localeCompare(b.tradingDate));

      const validated = validateDailyBars(barInputs, {
        provider: config.provider,
        agreementId: license.agreementId,
        sourceVersion: "twelvedata-v1",
        retrievedAt,
        adjustmentBasis: "total_return",
      });
      if (!validated.ok) throw new Error("Provider daily bars failed validation.");

      const quote: LiveQuote = {
        symbol: resolved.symbol,
        companyName: quoteRes.name?.trim() || resolved.companyName || resolved.symbol,
        exchange: "NSE",
        currency: "INR",
        sector: resolved.sector,
        industry: resolved.industry,
        price,
        previousClose: Number.isFinite(prevClose) ? prevClose : null,
        change: Number.isFinite(Number(quoteRes.change)) ? Number(quoteRes.change) : null,
        changePercent: Number.isFinite(Number(quoteRes.percent_change)) ? Number(quoteRes.percent_change) : null,
        open: Number.isFinite(Number(quoteRes.open)) ? Number(quoteRes.open) : null,
        dayHigh: Number.isFinite(Number(quoteRes.high)) ? Number(quoteRes.high) : null,
        dayLow: Number.isFinite(Number(quoteRes.low)) ? Number(quoteRes.low) : null,
        volume: Number.isFinite(Number(quoteRes.volume)) ? Number(quoteRes.volume) : null,
        fiftyTwoWeekHigh: Number.isFinite(Number(quoteRes.fifty_two_week?.high)) ? Number(quoteRes.fifty_two_week?.high) : null,
        fiftyTwoWeekLow: Number.isFinite(Number(quoteRes.fifty_two_week?.low)) ? Number(quoteRes.fifty_two_week?.low) : null,
        marketState: quoteRes.is_market_open ? "REGULAR" : "CLOSED",
        marketTime: quoteRes.datetime ?? null,
        retrievedAt,
        provider: config.provider,
        sourceAgreementId: license.agreementId,
        isDemoMode: false,
      };
      return { quote, bars: validated.records, license };
    }

    if (config.provider === "indianapi" && config.apiKey) {
      const payload = await fetchJson(
        `https://stock.indianapi.in/stock?name=${encodeURIComponent(resolved.symbol)}`,
        { ...DEFAULT_HEADERS, "X-Api-Key": config.apiKey },
      ) as {
        companyName?: string;
        industry?: string;
        currentPrice?: { NSE?: string | number; BSE?: string | number };
        percentChange?: string | number;
        yearHigh?: string | number;
        yearLow?: string | number;
      };
      const price = Number(payload.currentPrice?.NSE ?? payload.currentPrice?.BSE);
      if (!Number.isFinite(price) || price <= 0) {
        throw new Error("IndianAPI quote unavailable.");
      }
      const pct = Number(payload.percentChange);
      const quote: LiveQuote = {
        symbol: resolved.symbol,
        companyName: payload.companyName?.trim() || resolved.companyName || resolved.symbol,
        exchange: "NSE",
        currency: "INR",
        sector: resolved.sector,
        industry: payload.industry?.trim() || resolved.industry,
        price,
        previousClose: Number.isFinite(pct) && pct !== -100 ? price / (1 + pct / 100) : null,
        change: Number.isFinite(pct) && pct !== -100 ? price - price / (1 + pct / 100) : null,
        changePercent: Number.isFinite(pct) ? pct : null,
        open: null,
        dayHigh: null,
        dayLow: null,
        volume: null,
        fiftyTwoWeekHigh: Number.isFinite(Number(payload.yearHigh)) ? Number(payload.yearHigh) : null,
        fiftyTwoWeekLow: Number.isFinite(Number(payload.yearLow)) ? Number(payload.yearLow) : null,
        marketState: "REGULAR",
        marketTime: retrievedAt,
        retrievedAt,
        provider: config.provider,
        sourceAgreementId: license.agreementId,
        isDemoMode: false,
      };
      return { quote, bars: [], license };
    }

    // Fast native HTTP path (Yahoo Finance v8 + parallel metadata), with automatic Python yfinance fallback.
    try {
      let sector = resolved.sector;
      let industry = resolved.industry;
      let companyName = resolved.companyName;

      const [chartSettled, searchSettled] = await Promise.allSettled([
        yahooChart(resolved.yahooTicker, range),
        !resolved.isIndex && (!sector || !companyName) ? yahooSearch(resolved.symbol) : Promise.resolve([]),
      ]);

      if (chartSettled.status !== "fulfilled") {
        throw chartSettled.reason;
      }

      if (searchSettled.status === "fulfilled" && searchSettled.value.length > 0) {
        const exact = searchSettled.value.find((m) => m.symbol === resolved.symbol);
        if (exact) {
          sector = sector ?? exact.sector;
          industry = industry ?? exact.industry;
          companyName = companyName ?? exact.companyName;
        }
      }

      const result = chartSettled.value;
      const meta = result.meta!;
      const timestamps = result.timestamp ?? [];
      const quoteSeries = result.indicators?.quote?.[0];
      const adjSeries = result.indicators?.adjclose?.[0]?.adjclose;

      const byDate = new Map<string, DailyBarInput>();
      for (let index = 0; index < timestamps.length; index++) {
        const ts = timestamps[index];
        const rawClose = quoteSeries?.close?.[index];
        const rawOpen = quoteSeries?.open?.[index];
        const rawHigh = quoteSeries?.high?.[index];
        const rawLow = quoteSeries?.low?.[index];
        const rawVolume = quoteSeries?.volume?.[index];
        const adjClose = adjSeries?.[index];
        if (
          !Number.isFinite(ts) ||
          rawClose == null || !Number.isFinite(rawClose) || rawClose <= 0 ||
          rawOpen == null || !Number.isFinite(rawOpen) || rawOpen <= 0 ||
          rawHigh == null || !Number.isFinite(rawHigh) || rawHigh <= 0 ||
          rawLow == null || !Number.isFinite(rawLow) || rawLow <= 0
        ) {
          continue;
        }

        const tradingDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(ts * 1000));
        const scale = adjClose != null && Number.isFinite(adjClose) && adjClose > 0 ? adjClose / rawClose : 1;
        const openVal = rawOpen * scale;
        const closeVal = rawClose * scale;
        const highVal = Math.max(rawHigh * scale, openVal, closeVal);
        const lowVal = Math.min(rawLow * scale, openVal, closeVal);
        if (lowVal <= 0) continue;

        byDate.set(tradingDate, {
          providerInstrumentId: resolved.symbol,
          tradingDate,
          open: formatNumberDecimal(openVal),
          high: formatNumberDecimal(highVal),
          low: formatNumberDecimal(lowVal),
          close: formatNumberDecimal(closeVal),
          volume: String(Math.max(0, Math.round(rawVolume ?? 0))),
          currency: "INR",
        });
      }

      const rawBars = [...byDate.values()].sort((a, b) => a.tradingDate.localeCompare(b.tradingDate));
      let validatedBars: DailyBar[] = [];
      if (rawBars.length > 0) {
        const validated = validateDailyBars(rawBars, {
          provider: config.provider,
          agreementId: license.agreementId,
          sourceVersion: "yahoo-chart-v8",
          retrievedAt,
          adjustmentBasis: "total_return",
        });
        if (validated.ok) validatedBars = validated.records;
      }

      const price = Number(meta.regularMarketPrice);
      let prevClose: number | null =
        meta.previousClose != null && Number.isFinite(meta.previousClose) ? meta.previousClose : null;
      if (
        prevClose == null &&
        meta.regularMarketChangePercent != null &&
        Number.isFinite(meta.regularMarketChangePercent) &&
        meta.regularMarketChangePercent !== -100
      ) {
        prevClose = price / (1 + meta.regularMarketChangePercent / 100);
      }
      if (prevClose == null && range !== "5d" && rawBars.length >= 2) {
        const prevBarClose = Number(rawBars[rawBars.length - 2].close);
        if (Number.isFinite(prevBarClose) && prevBarClose > 0) prevClose = prevBarClose;
      }
      if (prevClose == null && meta.chartPreviousClose != null && Number.isFinite(meta.chartPreviousClose)) {
        prevClose = meta.chartPreviousClose;
      }
      const change = prevClose != null && Number.isFinite(prevClose) ? price - prevClose : null;
      const changePercent = prevClose != null && prevClose > 0 && change != null ? (change / prevClose) * 100 : null;
      const lastQuoteBarIndex = timestamps.length - 1;
      const latestOpen = lastQuoteBarIndex >= 0 ? quoteSeries?.open?.[lastQuoteBarIndex] ?? null : null;

      const quote: LiveQuote = {
        symbol: resolved.symbol,
        companyName: companyName || meta.longName?.trim() || meta.shortName?.trim() || resolved.symbol,
        exchange: "NSE",
        currency: "INR",
        sector,
        industry,
        price,
        previousClose: prevClose,
        change,
        changePercent,
        open: latestOpen != null && Number.isFinite(latestOpen) ? latestOpen : null,
        dayHigh: meta.regularMarketDayHigh ?? null,
        dayLow: meta.regularMarketDayLow ?? null,
        volume: meta.regularMarketVolume ?? null,
        fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh ?? null,
        fiftyTwoWeekLow: meta.fiftyTwoWeekLow ?? null,
        marketState: meta.marketState ?? "CLOSED",
        marketTime: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null,
        retrievedAt,
        provider: config.provider,
        sourceAgreementId: license.agreementId,
        isDemoMode: true,
      };

      return { quote, bars: validatedBars, license };
    } catch (httpErr) {
      if (config.provider === "yfinance") {
        const pyData = await runYfinancePython<{
          symbol: string;
          companyName: string;
          sector: string | null;
          industry: string | null;
          price: number;
          previousClose: number | null;
          open: number | null;
          dayHigh: number | null;
          dayLow: number | null;
          volume: number | null;
          fiftyTwoWeekHigh: number | null;
          fiftyTwoWeekLow: number | null;
          marketState: string;
          retrievedAt: string;
          bars: Array<{ tradingDate: string; open: number; high: number; low: number; close: number; volume: number }>;
        }>(["quote", resolved.yahooTicker, range]);

        if (pyData && Number.isFinite(pyData.price) && pyData.price > 0) {
          const barInputs: DailyBarInput[] = (pyData.bars ?? []).map((b) => ({
            providerInstrumentId: resolved.symbol,
            tradingDate: b.tradingDate,
            open: formatNumberDecimal(b.open),
            high: formatNumberDecimal(b.high),
            low: formatNumberDecimal(b.low),
            close: formatNumberDecimal(b.close),
            volume: String(Math.max(0, Math.round(b.volume))),
            currency: "INR",
          }));
          let validatedBars: DailyBar[] = [];
          if (barInputs.length > 0) {
            const validated = validateDailyBars(barInputs, {
              provider: config.provider,
              agreementId: license.agreementId,
              sourceVersion: "yfinance-py-v1",
              retrievedAt: pyData.retrievedAt || retrievedAt,
              adjustmentBasis: "total_return",
            });
            if (validated.ok) validatedBars = validated.records;
          }
          const prev = pyData.previousClose;
          const change = prev != null ? pyData.price - prev : null;
          const changePercent = prev && change != null ? (change / prev) * 100 : null;
          return {
            quote: {
              symbol: resolved.symbol,
              companyName: pyData.companyName || resolved.companyName || resolved.symbol,
              exchange: "NSE",
              currency: "INR",
              sector: pyData.sector ?? resolved.sector,
              industry: pyData.industry ?? resolved.industry,
              price: pyData.price,
              previousClose: prev,
              change,
              changePercent,
              open: pyData.open,
              dayHigh: pyData.dayHigh,
              dayLow: pyData.dayLow,
              volume: pyData.volume,
              fiftyTwoWeekHigh: pyData.fiftyTwoWeekHigh,
              fiftyTwoWeekLow: pyData.fiftyTwoWeekLow,
              marketState: pyData.marketState || "CLOSED",
              marketTime: pyData.retrievedAt || retrievedAt,
              retrievedAt: pyData.retrievedAt || retrievedAt,
              provider: config.provider,
              sourceAgreementId: license.agreementId,
              isDemoMode: true,
            },
            bars: validatedBars,
            license,
          };
        }
      }
      throw httpErr;
    }
  }

  async function searchSecurities(query: string): Promise<LiveSearchMatch[]> {
    return withTtlCache(
      `search:${config.provider}:${query.trim().toLowerCase()}`,
      120_000,
      useCache,
      async () => {
        const retrievedAt = nowFn().toISOString();
        const qUpper = query.trim().toUpperCase();
        const indexMatches: LiveSearchMatch[] = INDEX_LIST.filter(
          (idx) =>
            idx.label.includes(qUpper) ||
            idx.id.includes(qUpper) ||
            idx.aliases.some((alias) => alias.includes(qUpper)),
        ).map((idx) => ({
          securityId: idx.id,
          symbol: idx.id,
          companyName: `${idx.label} (${idx.industry})`,
          isin: null,
          sector: idx.sector,
          industry: idx.industry,
          provider: config.provider,
          retrievedAt,
          isDemoMode: config.provider === "yahoo_demo" || config.provider === "yfinance",
        }));

        if (config.provider === "twelvedata") {
          const td = await twelvedataSearch(query);
          return [...indexMatches, ...td].slice(0, 20);
        }
        if (config.provider === "indianapi" && config.apiKey) {
          const bundle = await fetchLiveHistoryAndQuote(query, "5d");
          return [
            ...indexMatches,
            {
              securityId: bundle.quote.symbol,
              symbol: bundle.quote.symbol,
              companyName: bundle.quote.companyName,
              isin: ISIN_PATTERN.test(query.trim().toUpperCase()) ? query.trim().toUpperCase() : null,
              sector: bundle.quote.sector,
              industry: bundle.quote.industry,
              provider: config.provider,
              retrievedAt: bundle.quote.retrievedAt,
              isDemoMode: false,
            },
          ].slice(0, 20);
        }
        try {
          const fast = await yahooSearch(query);
          if (fast.length > 0 || indexMatches.length > 0) return [...indexMatches, ...fast].slice(0, 20);
        } catch {
          // Fall back to yfinance Python search if configured.
        }
        if (config.provider === "yfinance") {
          const pySearch = await runYfinancePython<
            Array<{ symbol: string; companyName: string; sector: string | null; industry: string | null }>
          >(["search", query]);
          if (pySearch && pySearch.length > 0) {
            const isinHint = ISIN_PATTERN.test(query.trim().toUpperCase()) ? query.trim().toUpperCase() : null;
            const mapped = pySearch.slice(0, 20).map((item) => ({
              securityId: item.symbol,
              symbol: item.symbol,
              companyName: item.companyName,
              isin: isinHint,
              sector: item.sector,
              industry: item.industry,
              provider: config.provider,
              retrievedAt,
              isDemoMode: true,
            }));
            return [...indexMatches, ...mapped].slice(0, 20);
          }
        }
        if (indexMatches.length > 0) return indexMatches;
        return yahooSearch(query);
      },
    );
  }

  async function fetchMarketPulse(): Promise<MarketPulseItem[]> {
    return withTtlCache(`pulse:${config.provider}`, currentQuoteTtlMs(), useCache, async () => {
      const retrievedAt = nowFn().toISOString();
      const settled = await Promise.allSettled(
        INDEX_LIST.map(async (item): Promise<MarketPulseItem> => {
          const result = await yahooChart(item.id, "1mo");
          const meta = result.meta!;
          const price = Number(meta.regularMarketPrice);
          const closes = (result.indicators?.quote?.[0]?.close ?? []).filter(
            (v): v is number => v != null && Number.isFinite(v) && v > 0,
          );
          let prev =
            meta.previousClose != null && Number.isFinite(meta.previousClose) ? meta.previousClose : null;
          if (
            prev == null &&
            meta.regularMarketChangePercent != null &&
            Number.isFinite(meta.regularMarketChangePercent) &&
            meta.regularMarketChangePercent !== -100
          ) {
            prev = price / (1 + meta.regularMarketChangePercent / 100);
          }
          if (prev == null && closes.length >= 2) {
            prev = closes[closes.length - 2];
          }
          if (prev == null && meta.chartPreviousClose != null && Number.isFinite(meta.chartPreviousClose)) {
            prev = meta.chartPreviousClose;
          }
          const change = prev != null ? price - prev : null;
          const changePercent = prev && change != null ? (change / prev) * 100 : null;
          return {
            id: item.id,
            label: item.label,
            price,
            previousClose: prev,
            change,
            changePercent,
            marketState: meta.marketState ?? "CLOSED",
            retrievedAt,
            sparkline: closes.slice(-22),
          };
        }),
      );
      const httpItems = settled
        .filter((entry): entry is PromiseFulfilledResult<MarketPulseItem> => entry.status === "fulfilled")
        .map((entry) => entry.value);
      if (httpItems.length > 0) return httpItems;

      if (config.provider === "yfinance") {
        const pyPulse = await runYfinancePython<MarketPulseItem[]>(["pulse"]);
        if (pyPulse && pyPulse.length > 0) return pyPulse;
      }
      return [];
    });
  }

  return {
    config,
    searchSecurities,
    fetchLiveHistoryAndQuote,
    fetchMarketPulse,
  };
}
