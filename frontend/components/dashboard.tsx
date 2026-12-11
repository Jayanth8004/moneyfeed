"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Bell,
  BriefcaseBusiness,
  Calculator,
  Globe2,
  Landmark,
  LockKeyhole,
  MessageCircle,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  WalletCards,
} from "lucide-react";
import { authClient } from "@frontend/lib/auth-client";
import { AppSidebar } from "@frontend/components/app-sidebar";
import { MiniSparkline } from "@frontend/components/mini-sparkline";
import { getLiveRefreshIntervalMs, isNseMarketOpen } from "@frontend/lib/nse-market-hours";
import type { MarketPulseItem } from "@backend/market/live-provider";
import type { MarketNewsBucket } from "@backend/news/live-news-provider";

const fallbackIntelligence = [
  { key: "global" as const, label: "GLOBAL MARKETS", icon: Globe2, title: "Waiting for a verified feed", detail: "Global market context will appear when a licensed or configured source is connected." },
  { key: "india" as const, label: "INDIA & MACRO", icon: Landmark, title: "No verified updates yet", detail: "India and macro developments will be linked to their original sources." },
  { key: "commodities" as const, label: "COMMODITIES & FX", icon: Activity, title: "Data source not connected", detail: "Oil, gold and currency context will show an as-of time when available." },
];

export function Dashboard({ today }: { today: string }) {
  const [notice, setNotice] = useState("");
  const [pulse, setPulse] = useState<{
    status: "loading" | "ready" | "unavailable";
    provider?: string;
    isDemoMode?: boolean;
    items: MarketPulseItem[];
  }>({ status: "loading", items: [] });
  const [news, setNews] = useState<{
    status: "loading" | "ready" | "unavailable";
    provider?: string;
    retrievedAt?: string;
    buckets: MarketNewsBucket[];
  }>({ status: "loading", buckets: [] });
  const { data: session } = authClient.useSession();

  useEffect(() => {
    let active = true;

    const loadPulse = () => {
      void fetch("/api/markets/live?pulse=1", { cache: "no-store" })
        .then(async (response) => {
          const body = await response.json();
          if (!response.ok || body.status !== "ready") throw new Error("Pulse unavailable");
          return body as { provider: string; isDemoMode: boolean; items: MarketPulseItem[] };
        })
        .then((data) => {
          if (active) setPulse({ status: "ready", provider: data.provider, isDemoMode: data.isDemoMode, items: data.items });
        })
        .catch(() => {
          if (active) setPulse((prev) => (prev.items.length > 0 ? prev : { status: "unavailable", items: [] }));
        });
    };

    loadPulse();

    void fetch("/api/news/live", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok || body.status !== "ready") throw new Error("News unavailable");
        return body as { provider: string; retrievedAt: string; buckets: MarketNewsBucket[] };
      })
      .then((data) => {
        if (active) setNews({ status: "ready", provider: data.provider, retrievedAt: data.retrievedAt, buckets: data.buckets });
      })
      .catch(() => {
        if (active) setNews({ status: "unavailable", buckets: [] });
      });

    const intervalMs = getLiveRefreshIntervalMs();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") loadPulse();
    }, intervalMs);

    const onVisibility = () => {
      if (document.visibilityState === "visible" && isNseMarketOpen()) {
        loadPulse();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const primaryState = pulse.items[0]?.marketState;
  const statusLabel =
    pulse.status === "ready"
      ? primaryState === "REGULAR" || isNseMarketOpen()
        ? "NSE Live · Market Open"
        : "NSE Feed Connected · Market Closed"
      : "Market status unavailable";

  return (
    <div className="app-shell">
      <AppSidebar />
      <main className="main-area">
        <header className="topbar">
          <div className="crumb">
            MoneyFeed <span style={{ color: "#c0c8c3", padding: "0 8px" }}>/</span> <strong>Home</strong>
          </div>
          <div className="top-actions">
            <form className="search-box" action="/markets" method="get">
              <Search size={15} />
              <input
                name="q"
                aria-label="Search NSE securities"
                placeholder="Search NSE securities"
                style={{ border: 0, outline: 0, width: "100%", background: "transparent", color: "var(--ink)", fontSize: 11 }}
              />
            </form>
            <button
              className="icon-button"
              aria-label="Notifications"
              onClick={() => setNotice("Tax-rule source monitor & portfolio checks run on schedule. Check /tax for latest rule status.")}
            >
              <Bell size={16} />
            </button>
          </div>
        </header>

        <div className="content">
          <section className="welcome">
            <div>
              <p className="eyebrow">{today.toUpperCase()}</p>
              <h1>Good evening. Stay informed.</h1>
              <p>Evidence-first NSE market tracking, multi-agent AI research, portfolio optimization, and simple tax planning.</p>
            </div>
            <div className="status-pill">
              <span className={`status-dot ${pulse.status === "ready" ? "live" : ""}`} />
              {statusLabel}
            </div>
          </section>

          {pulse.status === "ready" ? (
            <div className="data-note">
              <TrendingUp size={14} />
              <span>
                Live market data ({pulse.provider})
                {news.status === "ready" ? ` & news (${news.provider})` : ""} connected · updated{" "}
                {new Date(pulse.items[0].retrievedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST.
              </span>
            </div>
          ) : (
            <div className="data-note">
              <LockKeyhole size={14} />
              <span>Live market and news feeds aren’t connected yet. Nothing on this page is simulated.</span>
            </div>
          )}

          {notice && (
            <div className="data-note" style={{ marginTop: 9 }}>
              <Sparkles size={14} />
              <span>{notice}</span>
            </div>
          )}

          {pulse.status === "ready" && (
            <section>
              <div className="section-head">
                <div>
                  <h2 className="section-title">Indian market pulse</h2>
                  <p className="section-sub">Observed index levels from configured market provider</p>
                </div>
                <Link className="text-link" href="/markets">
                  Explore Markets <ArrowRight size={13} />
                </Link>
              </div>
              <div className="pulse-grid">
                {pulse.items.map((item) => {
                  const up = (item.change ?? 0) >= 0;
                  return (
                    <Link
                      className="intel-card feature-link-card"
                      href={`/markets/${encodeURIComponent(item.id)}`}
                      key={item.id}
                      style={{ display: "block" }}
                    >
                      <div className="intel-top">
                        <div className="intel-icon">
                          {up ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />}
                        </div>
                        <span className="intel-tag">{item.label}</span>
                      </div>
                      <h3 className="intel-state" style={{ fontSize: 18 }}>
                        {item.price.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                      </h3>
                      <p className="intel-desc" style={{ color: up ? "var(--green)" : "#b84032", fontWeight: 600, marginBottom: 8 }}>
                        {item.change != null ? `${item.change >= 0 ? "+" : ""}${item.change.toFixed(2)}` : "—"}{" "}
                        ({item.changePercent != null ? `${item.changePercent >= 0 ? "+" : ""}${item.changePercent.toFixed(2)}%` : "—"})
                      </p>
                      <MiniSparkline values={item.sparkline} positive={up} height={34} />
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          <section>
            <div className="section-head">
              <div>
                <h2 className="section-title">What matters in the market</h2>
                <p className="section-sub">
                  {news.status === "ready"
                    ? `Attributed market headlines via ${news.provider}`
                    : "Important developments, grounded in traceable sources"}
                </p>
              </div>
              <Link className="text-link" href="/assistant">
                Analyze with AI <ArrowRight size={13} />
              </Link>
            </div>
            <div className="intel-grid">
              {fallbackIntelligence.map(({ key, label, icon: Icon, title, detail }) => {
                const bucket = news.buckets.find((b) => b.key === key);
                const top = bucket?.articles[0];
                return (
                  <article className="intel-card" key={label}>
                    <div className="intel-top">
                      <div className="intel-icon">
                        <Icon size={15} />
                      </div>
                      <span className="intel-tag">{label}</span>
                    </div>
                    {top ? (
                      <>
                        <h3 className="intel-state" style={{ lineHeight: 1.4 }}>
                          <a href={top.url} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
                            {top.title}
                          </a>
                        </h3>
                        <p className="intel-desc">
                          {top.publisher} · {new Date(top.publishedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
                        </p>
                      </>
                    ) : (
                      <>
                        <h3 className="intel-state">{title}</h3>
                        <p className="intel-desc">{detail}</p>
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          </section>

          <section>
            <div className="section-head">
              <div>
                <h2 className="section-title">Decision workspace</h2>
                <p className="section-sub">Multi-agent AI analysis, portfolio optimization, and simple tax planning</p>
              </div>
            </div>
            <div className="signal-grid">
              <Link className="signal-card feature-link-card" href="/assistant">
                <div className="signal-top">
                  <div className="signal-type">
                    <MessageCircle size={15} />
                    TradingAgents AI Committee
                  </div>
                  <ArrowRight size={14} color="var(--green)" />
                </div>
                <p className="signal-empty">
                  5-stage AI Analysts, Bull vs Bear debate, Trader &amp; Risk Guardian grounded in live NSE data, plus AI Q&amp;A.
                </p>
              </Link>
              <Link className="signal-card feature-link-card" href="/optimizer">
                <div className="signal-top">
                  <div className="signal-type">
                    <SlidersHorizontal size={15} />
                    Portfolio Optimizer
                  </div>
                  <ArrowRight size={14} color="var(--green)" />
                </div>
                <p className="signal-empty">
                  Deterministic risk analysis, 1% grid mean-variance optimization, and out-of-sample backtest replay.
                </p>
              </Link>
              <Link className="signal-card feature-link-card" href="/tax">
                <div className="signal-top">
                  <div className="signal-type">
                    <Calculator size={15} />
                    Simple Tax &amp; Legal Saving
                  </div>
                  <ArrowRight size={14} color="var(--green)" />
                </div>
                <p className="signal-empty">
                  Quick STCG/LTCG deduction calculator, live rule checks, and simple legal tax-saving planner (₹1 Cr preset).
                </p>
              </Link>
            </div>
          </section>

          <section>
            <div className="section-head">
              <div>
                <h2 className="section-title">Your portfolio</h2>
                <p className="section-sub">Your holdings stay private to your account</p>
              </div>
              <Link className="text-link" href="/portfolio">
                Portfolio details <ArrowRight size={13} />
              </Link>
            </div>
            <div className="panel portfolio-panel">
              <div className="portfolio-top">
                <div>
                  <h3 className="portfolio-heading">Portfolio overview</h3>
                  <p className="portfolio-kicker">
                    {session ? `Signed in as ${session.user.name}` : "No portfolio connected"}
                  </p>
                </div>
                <BriefcaseBusiness size={17} color="#8a9890" />
              </div>
              <div className="portfolio-empty">
                <div className="empty-art">
                  <WalletCards size={21} />
                </div>
                <div className="empty-copy">
                  <strong>
                    {session
                      ? "Manage your purchase lots, sales, and live valuation."
                      : "You haven’t signed in to a portfolio yet."}
                  </strong>
                  <p>
                    Record purchase lots or import CSV statements to track realized gains, cost concentration, risk, and optimized allocations.
                  </p>
                </div>
                <div className="portfolio-actions">
                  {session ? (
                    <>
                      <Link className="button-primary" href="/portfolio">
                        Open My Portfolio <ArrowRight size={13} />
                      </Link>
                      <Link className="button-secondary" href="/optimizer">
                        Optimize
                      </Link>
                    </>
                  ) : (
                    <>
                      <Link className="button-primary" href="/signup">
                        Create account <ArrowRight size={13} />
                      </Link>
                      <Link className="button-secondary" href="/login">
                        Sign in
                      </Link>
                    </>
                  )}
                </div>
              </div>
            </div>
          </section>

          <div className="footer-note">
            <ShieldCheck size={13} />
            For research and decision support. Signals and historical estimates are not guarantees of future performance.
          </div>
        </div>
      </main>
    </div>
  );
}
