"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Bookmark,
  MessageCircle,
  Pause,
  Play,
  RefreshCw,
} from "lucide-react";
import type { LiveQuote } from "@backend/market/live-provider";
import type { TechnicalFeatures } from "@backend/quant/technical-features";
import type { LiveNewsHeadline } from "@backend/news/live-rss";
import { StockIndicatorChart, type ChartBar, type ChartRange } from "@frontend/components/stock-indicator-chart";
import { InfoTip } from "@frontend/components/info-tip";
import { getLiveRefreshIntervalMs, isNseMarketOpen } from "@frontend/lib/nse-market-hours";

type HistoryPoint = ChartBar;

const RANGES: ReadonlyArray<{ id: ChartRange; label: string }> = [
  { id: "1mo", label: "1M" },
  { id: "3mo", label: "3M" },
  { id: "6mo", label: "6M" },
  { id: "1y", label: "1Y" },
  { id: "2y", label: "2Y" },
];

function formatInr(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatPct(value: number | null | undefined, multiplier = 1): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const scaled = value * multiplier;
  return `${scaled >= 0 ? "+" : ""}${scaled.toFixed(2)}%`;
}

export function LiveStockTracker({
  symbol,
  initialQuote,
  initialHistory,
  initialTechnicals,
  initialNews = [],
  isin,
}: {
  symbol: string;
  initialQuote: LiveQuote;
  initialHistory: HistoryPoint[];
  initialTechnicals: TechnicalFeatures | null;
  initialNews?: LiveNewsHeadline[];
  isin: string | null;
}) {
  const [quote, setQuote] = useState<LiveQuote>(initialQuote);
  const [history, setHistory] = useState<HistoryPoint[]>(initialHistory);
  const [technicals, setTechnicals] = useState<TechnicalFeatures | null>(initialTechnicals);
  const [news, setNews] = useState<LiveNewsHeadline[]>(initialNews);
  const [range, setRange] = useState<ChartRange>("1y");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(
    async (fetchRange: "1y" | "2y", includeNews = false) => {
      setRefreshing(true);
      try {
        const response = await fetch(
          `/api/markets/live?symbol=${encodeURIComponent(symbol)}&history=1&range=${fetchRange}&news=${includeNews ? "1" : "0"}`,
          { cache: "no-store" },
        );
        const data = await response.json();
        if (!response.ok || data.status !== "ready") {
          throw new Error(data.reason || "Could not refresh quote.");
        }
        setQuote(data.quote as LiveQuote);
        setHistory(data.history as HistoryPoint[]);
        setTechnicals((data.technicals as TechnicalFeatures | null) ?? null);
        if (includeNews && Array.isArray(data.news)) setNews(data.news as LiveNewsHeadline[]);
        setError("");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Live refresh temporarily unavailable.");
      } finally {
        setRefreshing(false);
      }
    },
    [symbol],
  );

  useEffect(() => {
    if (!autoRefresh) return;
    const activeBuffer: "1y" | "2y" = range === "2y" ? "2y" : "1y";
    const intervalMs = getLiveRefreshIntervalMs(quote.marketState);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refresh(activeBuffer, false);
      }
    }, intervalMs);
    const onVis = () => {
      if (document.visibilityState === "visible" && isNseMarketOpen()) {
        void refresh(activeBuffer, false);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [autoRefresh, quote.marketState, range, refresh]);

  const positive = (quote.change ?? 0) >= 0;
  const isIndex = quote.symbol.startsWith("^");
  const formatQuotePrice = (val: number | null | undefined) =>
    val == null || !Number.isFinite(val)
      ? "—"
      : isIndex
        ? val.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : formatInr(val);

  return (
    <>
      <section className="stock-header">
        <div>
          <p className="eyebrow">
            {isIndex ? "MARKET INDEX" : "NSE EQUITY"} · {quote.symbol}
            {quote.sector ? ` · ${quote.sector.toUpperCase()}` : ""}
          </p>
          <h1>{quote.companyName}</h1>
          <p>
            {isin ? `${isin} · ` : ""}
            {quote.industry ? `${quote.industry} · ` : ""}
            Source: {quote.provider} ({quote.isDemoMode ? "Personal Demo Feed" : "Configured Provider"}) ·
            updated {new Date(quote.retrievedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
          </p>
        </div>
        {!isIndex && (
          <div className="portfolio-actions">
            <Link
              className="button-secondary"
              href={`/watchlist?isin=${encodeURIComponent(isin ?? "")}&issuer=${encodeURIComponent(quote.companyName)}`}
            >
              <Bookmark size={15} />
              Add to watchlist
            </Link>
            <Link
              className="button-primary"
              href={`/assistant?symbol=${encodeURIComponent(quote.symbol)}`}
            >
              <MessageCircle size={15} />
              Run 5-Agent AI Analysis
            </Link>
          </div>
        )}
      </section>

      <section className="stock-card">
        <div className="stock-price-head">
          <div>
            <p className="eyebrow">
              {quote.marketState === "REGULAR" ? "LIVE MARKET QUOTE" : `LATEST QUOTE (${quote.marketState})`}
            </p>
            <div className="live-price-row">
              <h2>{formatQuotePrice(quote.price)}</h2>
              <InfoTip
                label={isIndex ? "What is this index level?" : "What is this share price?"}
                text={
                  isIndex
                    ? "Latest NSE/BSE index value in points. Green/red shows today's change versus yesterday's closing index level."
                    : "Latest NSE traded price per share. The green/red pill shows today's rupee and percentage change compared to yesterday's close."
                }
              />
              <span className={`live-change-badge ${positive ? "up" : "down"}`}>
                {positive ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
                {quote.change != null ? `${quote.change >= 0 ? "+" : ""}${quote.change.toFixed(2)}` : "—"}{" "}
                ({formatPct(quote.changePercent)})
              </span>
            </div>
            <p>
              Prev Close {formatQuotePrice(quote.previousClose)} · Day Range {formatQuotePrice(quote.dayLow)} –{" "}
              {formatQuotePrice(quote.dayHigh)} · Volume{" "}
              {quote.volume != null ? quote.volume.toLocaleString("en-IN") : "—"}
            </p>
          </div>
          <div className="live-controls">
            <button
              type="button"
              className="button-secondary"
              onClick={() => setAutoRefresh((v) => !v)}
              aria-pressed={autoRefresh}
            >
              {autoRefresh ? <Pause size={13} /> : <Play size={13} />}
              {autoRefresh ? "Auto Live ON" : "Auto Live OFF"}
            </button>
            <button
              type="button"
              className="button-secondary"
              disabled={refreshing}
              onClick={() => void refresh(range === "2y" ? "2y" : "1y", true)}
            >
              <RefreshCw size={13} className={refreshing ? "spin-icon" : ""} />
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </div>

        {error && <p className="collection-notice">{error}</p>}

        <div className="range-tabs" role="tablist" aria-label="Chart range">
          {RANGES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={range === item.id}
              className={`range-tab ${range === item.id ? "active" : ""}`}
              onClick={() => {
                setRange(item.id);
                if (item.id === "2y" && history.length < 300) {
                  void refresh("2y", false);
                }
              }}
            >
              {item.label}
            </button>
          ))}
        </div>

        <StockIndicatorChart history={history} range={range} isIndex={isIndex} />

        <dl className="tax-result-values">
          <div>
            <dt>Open</dt>
            <dd>{formatQuotePrice(quote.open)}</dd>
          </div>
          <div>
            <dt className="field-label-inline">
              52W Low
              <InfoTip
                label="What is 52-Week Low and High?"
                text="Lowest and highest level recorded over the last 52 weeks (1 full year)."
              />
            </dt>
            <dd>{formatQuotePrice(quote.fiftyTwoWeekLow)}</dd>
          </div>
          <div>
            <dt>52W High</dt>
            <dd>{formatQuotePrice(quote.fiftyTwoWeekHigh)}</dd>
          </div>
          <div>
            <dt>Agreement / Mode</dt>
            <dd>{quote.sourceAgreementId}</dd>
          </div>
        </dl>
      </section>

      <section className="stock-card" style={{ marginTop: 12 }}>
        <div className="stock-price-head">
          <div>
            <p className="eyebrow">POINT-IN-TIME TECHNICAL FEATURES</p>
            <h3>Computed from validated daily bars</h3>
          </div>
          <span className="collection-private">
            {technicals ? `${technicals.observationCount} sessions · ${technicals.version}` : "Insufficient history"}
          </span>
        </div>
        {technicals ? (
          <dl className="tech-grid">
            <div>
              <dt className="field-label-inline">
                RSI (14)
                <InfoTip
                  label="What is RSI (14)?"
                  text="Momentum meter from 0 to 100. Above 70 suggests the stock rose sharply (overbought); below 30 suggests a steep recent fall (oversold)."
                />
              </dt>
              <dd>{technicals.rsi14 != null ? technicals.rsi14.toFixed(2) : "—"}</dd>
            </div>
            <div>
              <dt className="field-label-inline">
                SMA 20
                <InfoTip
                  label="What is SMA (Simple Moving Average)?"
                  text="Average closing price of the last 20, 50, or 200 trading days. When price sits above its SMA, the trend is generally upwards."
                />
              </dt>
              <dd>{formatInr(technicals.sma20)}</dd>
            </div>
            <div>
              <dt>SMA 50</dt>
              <dd>{formatInr(technicals.sma50)}</dd>
            </div>
            <div>
              <dt>SMA 200</dt>
              <dd>{formatInr(technicals.sma200)}</dd>
            </div>
            <div>
              <dt className="field-label-inline">
                MACD / Signal
                <InfoTip
                  label="What is MACD?"
                  text="Trend-momentum indicator comparing fast (12-day) vs slow (26-day) moving averages against a 9-day signal line. MACD crossing above Signal can mark bullish momentum."
                />
              </dt>
              <dd>
                {technicals.macd != null ? technicals.macd.toFixed(2) : "—"} /{" "}
                {technicals.macdSignal != null ? technicals.macdSignal.toFixed(2) : "—"}
              </dd>
            </div>
            <div>
              <dt className="field-label-inline">
                20D Volatility (Ann.)
                <InfoTip
                  label="What is Volatility?"
                  text="How sharply the share price swings up and down over the past 20 trading days, scaled to a full year. Higher % = riskier short-term moves."
                />
              </dt>
              <dd>{formatPct(technicals.annualizedVolatility20, 100)}</dd>
            </div>
            <div>
              <dt>20D / 60D Return</dt>
              <dd>
                {formatPct(technicals.return20, 100)} / {formatPct(technicals.return60, 100)}
              </dd>
            </div>
            <div>
              <dt className="field-label-inline">
                Drawdown from Peak
                <InfoTip
                  label="What is Drawdown from Peak?"
                  text="How far the current price sits below its highest peak in this chart period (for example, -10% means 10% below its high)."
                />
              </dt>
              <dd>{formatPct(technicals.drawdownFromPeak, 100)}</dd>
            </div>
          </dl>
        ) : (
          <p className="field-help" style={{ marginTop: 10 }}>
            At least 20 daily bars are needed for full indicator coverage.
          </p>
        )}
        <p className="field-help" style={{ marginTop: 12 }}>
          <Activity size={12} style={{ verticalAlign: "middle", marginRight: 4 }} />
          Indicators are descriptive statistics on historical prices, not guaranteed buy/sell predictions.
        </p>
      </section>

      <section className="stock-card" style={{ marginTop: 12 }}>
        <p className="eyebrow">RECENT NEWS &amp; EVIDENCE</p>
        <h3>Latest coverage for {quote.symbol}</h3>
        {news.length === 0 ? (
          <p className="field-help" style={{ marginTop: 8 }}>
            No recent attributed headlines returned for this symbol right now.
          </p>
        ) : (
          <div className="lot-list" style={{ marginTop: 8 }}>
            {news.map((item, idx) => (
              <div className="lot-row" key={idx}>
                <div>
                  <strong>
                    <a href={item.url} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
                      {item.title}
                    </a>
                  </strong>
                  <span>
                    {item.publisher} · {new Date(item.publishedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
