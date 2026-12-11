"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, ExternalLink, MessageCircle } from "lucide-react";
import type { LiveQuote, MarketPulseItem } from "@backend/market/live-provider";
import { MiniSparkline } from "@frontend/components/mini-sparkline";
import { StockIndicatorChart, type ChartBar, type ChartRange } from "@frontend/components/stock-indicator-chart";
import { getLiveRefreshIntervalMs, isNseMarketOpen } from "@frontend/lib/nse-market-hours";

type BatchStockItem = {
  query: string;
  status: "ready" | "unavailable";
  quote?: LiveQuote;
  sparkline?: number[];
};

type SelectedCategory = "all" | "it" | "banking" | "industrial";

const EXPLORE_STOCKS: ReadonlyArray<{
  symbol: string;
  label: string;
  category: Exclude<SelectedCategory, "all">;
}> = [
  { symbol: "RELIANCE", label: "Reliance Industries", category: "industrial" },
  { symbol: "TCS", label: "Tata Consultancy Services", category: "it" },
  { symbol: "HDFCBANK", label: "HDFC Bank", category: "banking" },
  { symbol: "INFY", label: "Infosys", category: "it" },
  { symbol: "ICICIBANK", label: "ICICI Bank", category: "banking" },
  { symbol: "SBIN", label: "State Bank of India", category: "banking" },
  { symbol: "BHARTIARTL", label: "Bharti Airtel", category: "industrial" },
  { symbol: "ITC", label: "ITC Limited", category: "industrial" },
  { symbol: "AXISBANK", label: "Axis Bank", category: "banking" },
  { symbol: "WIPRO", label: "Wipro", category: "it" },
  { symbol: "LT", label: "Larsen & Toubro", category: "industrial" },
  { symbol: "SUNPHARMA", label: "Sun Pharma", category: "industrial" },
];

const RANGES: ReadonlyArray<{ id: ChartRange; label: string }> = [
  { id: "1mo", label: "1M" },
  { id: "3mo", label: "3M" },
  { id: "6mo", label: "6M" },
  { id: "1y", label: "1Y" },
  { id: "2y", label: "2Y" },
];

function formatPrice(val: number | null | undefined, isIndex: boolean): string {
  if (val == null || !Number.isFinite(val)) return "—";
  if (isIndex) {
    return val.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
}

export function MarketsExplore() {
  const [pulse, setPulse] = useState<MarketPulseItem[]>([]);
  const [pulseLoading, setPulseLoading] = useState(true);

  const [stocks, setStocks] = useState<BatchStockItem[]>([]);
  const [stocksLoading, setStocksLoading] = useState(true);
  const [category, setCategory] = useState<SelectedCategory>("all");

  const [selectedSymbol, setSelectedSymbol] = useState<string>("^NSEI");
  const [selectedTitle, setSelectedTitle] = useState<string>("NIFTY 50");
  const [selectedQuote, setSelectedQuote] = useState<LiveQuote | null>(null);
  const [selectedHistory, setSelectedHistory] = useState<ChartBar[]>([]);
  const [chartRange, setChartRange] = useState<ChartRange>("1y");
  const [chartLoading, setChartLoading] = useState(true);
  const [chartError, setChartError] = useState("");

  const loadChart = useCallback(async (symbol: string, title: string, fetchRange: "1y" | "2y") => {
    setSelectedSymbol(symbol);
    setSelectedTitle(title);
    setChartLoading(true);
    setChartError("");
    try {
      const res = await fetch(
        `/api/markets/live?symbol=${encodeURIComponent(symbol)}&history=1&range=${fetchRange}&news=0`,
        { cache: "no-store" },
      );
      const data = await res.json();
      if (!res.ok || data.status !== "ready") {
        throw new Error(data.reason || "Chart unavailable.");
      }
      setSelectedQuote(data.quote as LiveQuote);
      setSelectedHistory((data.history as ChartBar[]) ?? []);
    } catch (err) {
      setChartError(err instanceof Error ? err.message : "Could not load graph.");
    } finally {
      setChartLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    void fetch("/api/markets/live?pulse=1", { cache: "no-store" })
      .then(async (r) => (r.ok ? r.json() : null))
      .then((data: { status?: string; items?: MarketPulseItem[] } | null) => {
        if (active && data?.status === "ready" && Array.isArray(data.items)) {
          setPulse(data.items);
        }
      })
      .finally(() => {
        if (active) setPulseLoading(false);
      });

    const symbolList = EXPLORE_STOCKS.map((s) => s.symbol).join(",");
    void fetch(`/api/markets/live?symbols=${encodeURIComponent(symbolList)}&sparkline=1`, {
      cache: "no-store",
    })
      .then(async (r) => (r.ok ? r.json() : null))
      .then((data: { status?: string; quotes?: BatchStockItem[] } | null) => {
        if (active && data?.status === "ready" && Array.isArray(data.quotes)) {
          setStocks(data.quotes);
        }
      })
      .finally(() => {
        if (active) setStocksLoading(false);
      });

    void fetch(`/api/markets/live?symbol=${encodeURIComponent("^NSEI")}&history=1&range=1y&news=0`, {
      cache: "no-store",
    })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok || data.status !== "ready") {
          throw new Error(data.reason || "Chart unavailable.");
        }
        return data as { quote: LiveQuote; history: ChartBar[] };
      })
      .then((data) => {
        if (active) {
          setSelectedQuote(data.quote);
          setSelectedHistory(data.history ?? []);
          setChartError("");
        }
      })
      .catch((err) => {
        if (active) setChartError(err instanceof Error ? err.message : "Could not load graph.");
      })
      .finally(() => {
        if (active) setChartLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Auto-sync live prices & active chart automatically during NSE market hours (09:00–15:40 IST)
  useEffect(() => {
    const intervalMs = getLiveRefreshIntervalMs(selectedQuote?.marketState);
    const syncLive = () => {
      if (document.visibilityState !== "visible") return;
      void fetch("/api/markets/live?pulse=1", { cache: "no-store" })
        .then(async (r) => (r.ok ? r.json() : null))
        .then((data: { status?: string; items?: MarketPulseItem[] } | null) => {
          if (data?.status === "ready" && Array.isArray(data.items)) setPulse(data.items);
        })
        .catch(() => {});

      const symbolList = EXPLORE_STOCKS.map((s) => s.symbol).join(",");
      void fetch(`/api/markets/live?symbols=${encodeURIComponent(symbolList)}&sparkline=1`, {
        cache: "no-store",
      })
        .then(async (r) => (r.ok ? r.json() : null))
        .then((data: { status?: string; quotes?: BatchStockItem[] } | null) => {
          if (data?.status === "ready" && Array.isArray(data.quotes)) setStocks(data.quotes);
        })
        .catch(() => {});

      const fetchRange: "1y" | "2y" = chartRange === "2y" ? "2y" : "1y";
      void fetch(
        `/api/markets/live?symbol=${encodeURIComponent(selectedSymbol)}&history=1&range=${fetchRange}&news=0`,
        { cache: "no-store" },
      )
        .then(async (r) => (r.ok ? r.json() : null))
        .then((data: { status?: string; quote?: LiveQuote; history?: ChartBar[] } | null) => {
          if (data?.status === "ready" && data.quote && Array.isArray(data.history)) {
            setSelectedQuote(data.quote);
            setSelectedHistory(data.history);
          }
        })
        .catch(() => {});
    };

    const timer = window.setInterval(syncLive, intervalMs);
    const onVis = () => {
      if (document.visibilityState === "visible" && isNseMarketOpen()) syncLive();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [chartRange, selectedQuote?.marketState, selectedSymbol]);

  const filteredStocks = EXPLORE_STOCKS.filter((s) => category === "all" || s.category === category);
  const isSelectedIndex = selectedSymbol.startsWith("^");
  const selectedPositive = (selectedQuote?.change ?? 0) >= 0;

  return (
    <div style={{ display: "grid", gap: 22, marginTop: 18 }}>
      {/* 1. Indian Market Indices with Sparkline Graphs */}
      <section aria-label="Indian market indices">
        <div className="section-head" style={{ marginTop: 4 }}>
          <div>
            <h2 className="section-title">Indian Indices</h2>
            <p className="section-sub">Click any index to inspect its live graph and technical indicators</p>
          </div>
        </div>
        <div className="groww-index-grid">
          {pulseLoading && pulse.length === 0
            ? ["NIFTY 50", "NIFTY BANK", "BSE SENSEX", "INDIA VIX"].map((label) => (
                <div key={label} className="groww-card">
                  <span className="groww-card-sub">{label}</span>
                  <strong className="groww-card-price">Loading…</strong>
                </div>
              ))
            : pulse.map((item) => {
                const up = (item.change ?? 0) >= 0;
                const active = selectedSymbol === item.id;
                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    className={`groww-card ${active ? "active" : ""}`}
                    onClick={() => void loadChart(item.id, item.label, chartRange === "2y" ? "2y" : "1y")}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        void loadChart(item.id, item.label, chartRange === "2y" ? "2y" : "1y");
                      }
                    }}
                  >
                    <div className="groww-card-top">
                      <div>
                        <strong className="groww-card-title">{item.label}</strong>
                        <span className="groww-card-sub">{item.id}</span>
                      </div>
                      <Link
                        href={`/markets/${encodeURIComponent(item.id)}`}
                        className="groww-card-ext"
                        title={`Open full ${item.label} page`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <ExternalLink size={13} />
                      </Link>
                    </div>
                    <div className="groww-card-spark">
                      <MiniSparkline values={item.sparkline} positive={up} height={38} />
                    </div>
                    <div className="groww-card-bottom">
                      <strong className="groww-card-price">{formatPrice(item.price, true)}</strong>
                      <span className={`groww-chg ${up ? "up" : "down"}`}>
                        {item.change != null ? `${item.change >= 0 ? "+" : ""}${item.change.toFixed(2)}` : "—"}{" "}
                        ({item.changePercent != null ? `${item.changePercent >= 0 ? "+" : ""}${item.changePercent.toFixed(2)}%` : "—"})
                      </span>
                    </div>
                  </div>
                );
              })}
        </div>
      </section>

      {/* 2. Interactive Live Graph Panel right inside /markets */}
      <section className="stock-card" aria-label="Interactive market chart">
        <div className="stock-price-head">
          <div>
            <p className="eyebrow">
              {isSelectedIndex ? "LIVE INDEX CHART" : "LIVE STOCK CHART"} · {selectedSymbol}
            </p>
            <div className="live-price-row">
              <h2 style={{ fontSize: 24 }}>{selectedQuote?.companyName || selectedTitle}</h2>
              {selectedQuote && (
                <>
                  <strong style={{ fontSize: 22 }}>{formatPrice(selectedQuote.price, isSelectedIndex)}</strong>
                  <span className={`live-change-badge ${selectedPositive ? "up" : "down"}`}>
                    {selectedPositive ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
                    {selectedQuote.change != null
                      ? `${selectedQuote.change >= 0 ? "+" : ""}${selectedQuote.change.toFixed(2)}`
                      : "—"}{" "}
                    (
                    {selectedQuote.changePercent != null
                      ? `${selectedQuote.changePercent >= 0 ? "+" : ""}${selectedQuote.changePercent.toFixed(2)}%`
                      : "—"}
                    )
                  </span>
                </>
              )}
            </div>
          </div>
          <div className="portfolio-actions">
            <Link className="button-secondary" href={`/markets/${encodeURIComponent(selectedSymbol)}`}>
              <ExternalLink size={13} />
              Open Full Page
            </Link>
            {!isSelectedIndex && (
              <Link className="button-primary" href={`/assistant?symbol=${encodeURIComponent(selectedSymbol)}`}>
                <MessageCircle size={13} />
                5-Agent AI
              </Link>
            )}
          </div>
        </div>

        <div className="range-tabs" role="tablist" aria-label="Market chart range">
          {RANGES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={chartRange === item.id}
              className={`range-tab ${chartRange === item.id ? "active" : ""}`}
              onClick={() => {
                setChartRange(item.id);
                if (item.id === "2y" && selectedHistory.length < 300) {
                  void loadChart(selectedSymbol, selectedTitle, "2y");
                }
              }}
            >
              {item.label}
            </button>
          ))}
        </div>

        {chartLoading && selectedHistory.length === 0 ? (
          <p className="field-help" style={{ marginTop: 16 }}>
            Loading live chart for {selectedTitle}…
          </p>
        ) : chartError ? (
          <p className="collection-notice">{chartError}</p>
        ) : (
          <StockIndicatorChart history={selectedHistory} range={chartRange} isIndex={isSelectedIndex} />
        )}
      </section>

      {/* 3. Groww-Style NSE Stocks Explorer Grid */}
      <section aria-label="Explore NSE stocks">
        <div className="section-head" style={{ marginTop: 4, flexWrap: "wrap", gap: 10 }}>
          <div>
            <h2 className="section-title">Explore NSE Stocks</h2>
            <p className="section-sub">Click any stock card to view its chart &amp; indicators above, or open its full page</p>
          </div>
          <div className="simple-preset-row" style={{ marginBottom: 0 }}>
            {[
              { id: "all", label: "All Popular" },
              { id: "it", label: "IT & Tech" },
              { id: "banking", label: "Banking & Finance" },
              { id: "industrial", label: "Energy & Consumer" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`ind-pill ${category === tab.id ? "active" : ""}`}
                onClick={() => setCategory(tab.id as SelectedCategory)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="groww-stock-grid">
          {filteredStocks.map((meta) => {
            const match = stocks.find((s) => s.query === meta.symbol);
            const q = match?.status === "ready" ? match.quote : undefined;
            const up = (q?.change ?? 0) >= 0;
            const active = selectedSymbol === meta.symbol;
            return (
              <div
                key={meta.symbol}
                role="button"
                tabIndex={0}
                className={`groww-card ${active ? "active" : ""}`}
                onClick={() => void loadChart(meta.symbol, meta.label, chartRange === "2y" ? "2y" : "1y")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    void loadChart(meta.symbol, meta.label, chartRange === "2y" ? "2y" : "1y");
                  }
                }}
              >
                <div className="groww-card-top">
                  <div>
                    <strong className="groww-card-title">{meta.symbol}</strong>
                    <span className="groww-card-sub">{q?.companyName || meta.label}</span>
                  </div>
                  <Link
                    href={`/markets/${encodeURIComponent(meta.symbol)}`}
                    className="groww-card-ext"
                    title={`Open ${meta.symbol} full page`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <ExternalLink size={13} />
                  </Link>
                </div>

                <div className="groww-card-spark">
                  {stocksLoading && !match ? (
                    <div style={{ height: 38 }} />
                  ) : (
                    <MiniSparkline values={match?.sparkline} positive={up} height={38} />
                  )}
                </div>

                <div className="groww-card-bottom">
                  <strong className="groww-card-price">
                    {q ? formatPrice(q.price, false) : stocksLoading ? "Loading…" : "Unavailable"}
                  </strong>
                  {q && (
                    <span className={`groww-chg ${up ? "up" : "down"}`}>
                      {q.changePercent != null ? `${q.changePercent >= 0 ? "+" : ""}${q.changePercent.toFixed(2)}%` : "—"}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
