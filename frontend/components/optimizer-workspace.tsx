"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ShieldCheck, SlidersHorizontal, TrendingUp } from "lucide-react";
import { authClient } from "@frontend/lib/auth-client";
import { AppSidebar } from "@frontend/components/app-sidebar";
import type { QuantAnalysisResponse } from "@backend/quant/portfolio-analysis-service";

type PortfolioSummary = { id: string; name: string };

const PRESET_BASKET = "RELIANCE, TCS, HDFCBANK, INFY, ITC";

function pct(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(2)}%`;
}

function inr(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);
}

export function OptimizerWorkspace({ initialPortfolioId }: { initialPortfolioId?: string }) {
  const { data: session } = authClient.useSession();
  const [portfolios, setPortfolios] = useState<PortfolioSummary[]>([]);
  const [mode, setMode] = useState<"symbols" | "portfolio">(initialPortfolioId ? "portfolio" : "symbols");
  const [portfolioId, setPortfolioId] = useState(initialPortfolioId ?? "");
  const [symbolsInput, setSymbolsInput] = useState(PRESET_BASKET);
  const [riskPreference, setRiskPreference] = useState<"conservative" | "moderate" | "aggressive">("moderate");
  const [horizonYears, setHorizonYears] = useState<1 | 3 | 5>(3);
  const [maxStockPct, setMaxStockPct] = useState("40");
  const [maxSectorPct, setMaxSectorPct] = useState("60");
  const [returnSessions, setReturnSessions] = useState("120");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<QuantAnalysisResponse | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!session?.user.id) return;
    let active = true;
    void fetch("/api/portfolios", { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as { portfolios: PortfolioSummary[] }).portfolios : []))
      .then((items) => {
        if (active) {
          setPortfolios(items);
          if (!portfolioId && items.length > 0) setPortfolioId(items[0].id);
        }
      })
      .catch(() => {
        // Optional portfolio selector.
      });
    return () => {
      active = false;
    };
  }, [session?.user.id, portfolioId]);

  async function runAnalysis(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRunning(true);
    setError("");
    setResult(null);

    const symbols = symbolsInput
      .split(/[\s,]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);

    try {
      const response = await fetch("/api/quant/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(mode === "portfolio" && portfolioId ? { portfolioId } : { symbols }),
          riskPreference,
          horizonYears,
          maxStockWeight: Math.min(1, Math.max(0.15, Number(maxStockPct) / 100 || 0.4)),
          maxSectorWeight: Math.min(1, Math.max(0.2, Number(maxSectorPct) / 100 || 0.6)),
          minMedianDailyVolumeShares: 10_000,
          returnSessions: Number(returnSessions) || 120,
        }),
      });
      const data = (await response.json()) as QuantAnalysisResponse & { error?: string };
      if (!response.ok && data.status !== "unavailable") {
        throw new Error(data.error || "Analysis failed.");
      }
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not run portfolio optimization.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="app-shell">
      <AppSidebar />
      <main className="main-area">
        <header className="topbar">
          <div className="crumb">
            MoneyFeed <span style={{ color: "#c0c8c3", padding: "0 8px" }}>/</span> <strong>Optimizer</strong>
          </div>
          <div className="top-actions">
            <span className="data-source-label">Deterministic 1% grid · total-return INR</span>
          </div>
        </header>

        <div className="content collection-content">
          <section className="welcome">
            <div>
              <p className="eyebrow">QUANTITATIVE ENGINE</p>
              <h1>Portfolio Optimization &amp; Risk Lab</h1>
              <p>
                Evaluate historical volatility, drawdown, mean-variance-downside optimal weights, and out-of-sample next-close backtest replay.
              </p>
            </div>
          </section>

          <div className="data-note">
            <SlidersHorizontal size={14} />
            <span>
              Optimization uses aligned total-return daily bars, shrunk historical sample means (75% toward cross-sectional mean), and explicit stock/sector caps.
            </span>
          </div>

          <form className="tax-form" onSubmit={runAnalysis}>
            {session && portfolios.length > 0 && (
              <div className="range-tabs" style={{ marginBottom: 16 }}>
                <button
                  type="button"
                  className={`range-tab ${mode === "symbols" ? "active" : ""}`}
                  onClick={() => setMode("symbols")}
                >
                  Custom NSE Basket
                </button>
                <button
                  type="button"
                  className={`range-tab ${mode === "portfolio" ? "active" : ""}`}
                  onClick={() => setMode("portfolio")}
                >
                  Saved Moneyfeed Portfolio
                </button>
              </div>
            )}

            <div className="tax-form-grid">
              {mode === "portfolio" && portfolios.length > 0 ? (
                <label className="field-label">
                  Select your portfolio
                  <select value={portfolioId} onChange={(e) => setPortfolioId(e.target.value)} className="select-input">
                    {portfolios.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="field-label">
                  NSE Symbols (2–8 stocks, comma-separated)
                  <input
                    required
                    value={symbolsInput}
                    onChange={(e) => setSymbolsInput(e.target.value)}
                    placeholder="RELIANCE, TCS, HDFCBANK, INFY, ITC"
                  />
                  <span className="field-help">Example: RELIANCE, TCS, HDFCBANK, INFY, ITC</span>
                </label>
              )}

              <label className="field-label">
                Risk preference
                <select
                  value={riskPreference}
                  onChange={(e) => setRiskPreference(e.target.value as "conservative" | "moderate" | "aggressive")}
                  className="select-input"
                >
                  <option value="conservative">Conservative (higher risk penalty)</option>
                  <option value="moderate">Moderate (balanced)</option>
                  <option value="aggressive">Aggressive (growth tilted)</option>
                </select>
              </label>

              <label className="field-label">
                Investment horizon
                <select
                  value={horizonYears}
                  onChange={(e) => setHorizonYears(Number(e.target.value) as 1 | 3 | 5)}
                  className="select-input"
                >
                  <option value={1}>1 Year</option>
                  <option value={3}>3 Years</option>
                  <option value={5}>5 Years</option>
                </select>
              </label>

              <label className="field-label">
                Lookback return sessions
                <select
                  value={returnSessions}
                  onChange={(e) => setReturnSessions(e.target.value)}
                  className="select-input"
                >
                  <option value="60">60 trading sessions (~3M)</option>
                  <option value="120">120 trading sessions (~6M)</option>
                  <option value="200">200 trading sessions (~10M)</option>
                </select>
              </label>

              <label className="field-label">
                Max single stock weight (%)
                <input
                  type="number"
                  min={20}
                  max={100}
                  value={maxStockPct}
                  onChange={(e) => setMaxStockPct(e.target.value)}
                />
              </label>

              <label className="field-label">
                Max single sector weight (%)
                <input
                  type="number"
                  min={25}
                  max={100}
                  value={maxSectorPct}
                  onChange={(e) => setMaxSectorPct(e.target.value)}
                />
              </label>
            </div>

            <div className="portfolio-actions" style={{ marginTop: 18 }}>
              <button className="button-primary" type="submit" disabled={running}>
                <SlidersHorizontal size={14} />
                {running ? "Fetching bars & optimizing…" : "Run risk & optimization"}
              </button>
              <Link className="button-secondary" href="/markets">
                <TrendingUp size={14} />
                Browse NSE stocks
              </Link>
            </div>
          </form>

          {error && <p className="collection-notice">{error}</p>}

          {result?.status === "unavailable" && (
            <section className="tax-result">
              <div className="tax-context">
                <strong>Optimization unavailable</strong>
                <p>{result.reason}</p>
              </div>
            </section>
          )}

          {result?.status === "ready" && (
            <>
              <div className="stock-analysis-grid" style={{ marginTop: 18 }}>
                <section className="stock-card">
                  <p className="eyebrow">CURRENT / BASELINE RISK</p>
                  <h3>{mode === "portfolio" ? "Your current holdings" : "Equal-weight baseline"}</h3>
                  {result.currentRisk.status === "ready" ? (
                    <dl className="tech-grid">
                      <div>
                        <dt>Annualized Volatility</dt>
                        <dd>{pct(result.currentRisk.annualizedVolatility)}</dd>
                      </div>
                      <div>
                        <dt>Downside Deviation</dt>
                        <dd>{pct(result.currentRisk.annualizedDownsideDeviation)}</dd>
                      </div>
                      <div>
                        <dt>Max Drawdown</dt>
                        <dd>{pct(result.currentRisk.maximumDrawdown)}</dd>
                      </div>
                      <div>
                        <dt>Sharpe (6.5% Rf)</dt>
                        <dd>{result.currentRisk.sharpeRatio != null ? result.currentRisk.sharpeRatio.toFixed(2) : "—"}</dd>
                      </div>
                    </dl>
                  ) : (
                    <p>{result.currentRisk.reason}</p>
                  )}
                </section>

                <section className="stock-card">
                  <p className="eyebrow">OPTIMIZED PORTFOLIO</p>
                  <h3>
                    {result.optimization.status === "ready"
                      ? `${result.optimization.riskPreference.toUpperCase()} · ${result.optimization.horizonYears}Y`
                      : "Optimization failed"}
                  </h3>
                  {result.optimization.status === "ready" ? (
                    <dl className="tech-grid">
                      <div>
                        <dt>Shrunk Expected Return</dt>
                        <dd>{pct(result.optimization.expectedAnnualReturn)}</dd>
                      </div>
                      <div>
                        <dt>Optimized Volatility</dt>
                        <dd>{pct(result.optimization.annualizedVolatility)}</dd>
                      </div>
                      <div>
                        <dt>Downside Deviation</dt>
                        <dd>{pct(result.optimization.annualizedDownsideDeviation)}</dd>
                      </div>
                      <div>
                        <dt>Optimized Sharpe</dt>
                        <dd>
                          {result.optimizedRisk.status === "ready" && result.optimizedRisk.sharpeRatio != null
                            ? result.optimizedRisk.sharpeRatio.toFixed(2)
                            : "—"}
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <p>{result.optimization.reason}</p>
                  )}
                </section>
              </div>

              {result.optimization.status === "ready" && (
                <section className="cost-mix" style={{ marginTop: 14 }}>
                  <div className="section-head">
                    <div>
                      <h2 className="section-title">Optimal target weights (1% grid)</h2>
                      <p className="section-sub">
                        Window {result.optimization.firstTradingDate} to {result.optimization.lastTradingDate} ·{" "}
                        {result.optimization.returnObservations} sessions · {result.provider}
                      </p>
                    </div>
                  </div>
                  <div className="cost-mix-list">
                    {[...result.optimization.allocations]
                      .sort((a, b) => b.weight - a.weight)
                      .map((alloc) => {
                        const sec = result.securities.find((s) => s.symbol === alloc.instrumentId);
                        return (
                          <div className="cost-mix-row" key={alloc.instrumentId}>
                            <div className="cost-mix-heading">
                              <span>
                                <strong>
                                  <Link href={`/markets/${encodeURIComponent(alloc.instrumentId)}`}>
                                    {alloc.instrumentId}
                                  </Link>{" "}
                                  · {sec?.companyName ?? alloc.instrumentId}
                                </strong>
                                <small>
                                  {alloc.sector} · Current {pct(sec?.currentWeight)} · Median Vol{" "}
                                  {alloc.medianDailyVolumeShares.toLocaleString("en-IN")} shares/day
                                </small>
                              </span>
                              <strong>{pct(alloc.weight)}</strong>
                            </div>
                            <div className="cost-mix-track">
                              <div style={{ width: `${alloc.weight * 100}%` }} />
                            </div>
                          </div>
                        );
                      })}
                  </div>
                  <ul className="tax-notices">
                    {result.optimization.limitations.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </section>
              )}

              {result.backtest.status === "ready" && (
                <section className="tax-result" style={{ marginTop: 14 }}>
                  <div className="tax-result-header">
                    <div>
                      <p className="eyebrow">OUT-OF-SAMPLE BACKTEST REPLAY (₹10,00,000 INITIAL)</p>
                      <h2>{inr(result.backtest.finalValueRupees)}</h2>
                    </div>
                    <span className="collection-private">{result.backtest.executionPolicy}</span>
                  </div>
                  <p className="tax-result-meta">
                    {result.backtest.firstTradingDate} → {result.backtest.lastTradingDate} · First execution{" "}
                    {result.backtest.firstExecutionDate} · 10 bps cost + 5 bps slippage
                  </p>
                  <dl className="tax-result-values">
                    <div>
                      <dt>Total Return</dt>
                      <dd>{pct(result.backtest.totalReturn)}</dd>
                    </div>
                    <div>
                      <dt>CAGR</dt>
                      <dd>{pct(result.backtest.cagr)}</dd>
                    </div>
                    <div>
                      <dt>Max Drawdown</dt>
                      <dd>{pct(result.backtest.maximumDrawdown)}</dd>
                    </div>
                    <div>
                      <dt>Costs + Slippage</dt>
                      <dd>{inr(result.backtest.transactionCostsRupees + result.backtest.slippageRupees)}</dd>
                    </div>
                  </dl>
                  <ul className="tax-notices">
                    {result.backtest.limitations.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}

          <p className="footer-note">
            <ShieldCheck size={13} />
            Quantitative outputs are historical simulations for research and education, not SEBI-registered investment advice.
          </p>
        </div>
      </main>
    </div>
  );
}
