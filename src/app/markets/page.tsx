import Link from "next/link";
import { headers } from "next/headers";
import { Search, TrendingUp } from "lucide-react";
import { db, dbReady } from "@backend/db";
import { searchStoredSecurities, indiaDate, type SecuritySearchResult } from "@backend/market/search-stored-securities";
import { allowPublicRequest } from "@backend/lib/api-rate-limit";
import { trustedClientAddress } from "@backend/lib/trusted-client-address";
import { createLiveMarketProvider, getLiveProviderConfig } from "@backend/market/live-provider";
import { AppSidebar } from "@frontend/components/app-sidebar";
import { MarketsExplore } from "@frontend/components/markets-explore";

export const dynamic = "force-dynamic";

type LiveSearchRender =
  | { kind: "stored"; result: SecuritySearchResult }
  | {
      kind: "live";
      asOf: string;
      provider: string;
      isDemoMode: boolean;
      matches: Array<{
        securityId: string;
        symbol: string;
        companyName: string;
        isin: string | null;
        sector: string | null;
        provider: string;
        retrievedAt: string;
      }>;
    };

export default async function MarketsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const parameter = (await searchParams).q;
  await dbReady;
  const query = typeof parameter === "string" ? parameter.trim() : "";
  const liveConfig = getLiveProviderConfig();
  let view: LiveSearchRender | null = null;

  if (query.length >= 2 && query.length <= 80) {
    if (!db && !liveConfig) {
      view = { kind: "stored", result: { status: "unavailable", reason: "Security search is not configured yet." } };
    } else {
      let storedResult: SecuritySearchResult | null = null;
      let rateBlocked = false;

      if (db) {
        try {
          const address = trustedClientAddress(
            await headers(),
            process.env.AUTH_CLIENT_IP_HEADER,
            process.env.NODE_ENV === "production",
          );
          const secret = process.env.BETTER_AUTH_SECRET;
          if (!address || !secret || secret.length < 32) {
            storedResult = { status: "unavailable", reason: "Security search is temporarily unavailable." };
          } else if (!(await allowPublicRequest(db, "market-search", address, secret)).allowed) {
            storedResult = { status: "unavailable", reason: "Too many searches. Try again shortly." };
            rateBlocked = true;
          } else {
            storedResult = await searchStoredSecurities(db, query);
          }
        } catch {
          storedResult = { status: "unavailable", reason: "Security search is temporarily unavailable." };
        }
      }

      if (storedResult?.status === "ready") {
        view = { kind: "stored", result: storedResult };
      } else if (!rateBlocked && liveConfig) {
        try {
          const provider = createLiveMarketProvider(liveConfig);
          const matches = await provider.searchSecurities(query);
          view = {
            kind: "live",
            asOf: indiaDate(new Date()),
            provider: liveConfig.provider,
            isDemoMode: liveConfig.provider === "yahoo_demo",
            matches,
          };
        } catch {
          view = {
            kind: "stored",
            result: storedResult ?? { status: "unavailable", reason: "Security search is temporarily unavailable." },
          };
        }
      } else {
        view = {
          kind: "stored",
          result: storedResult ?? { status: "unavailable", reason: "Security search is not configured yet." },
        };
      }
    }
  }

  return (
    <div className="app-shell">
      <AppSidebar />
      <main className="main-area">
        <header className="topbar">
          <div className="crumb">
            MoneyFeed <span style={{ color: "#c0c8c3", padding: "0 8px" }}>/</span> <strong>Markets</strong>
          </div>
          <div className="top-actions">
            <span className="data-source-label">
              {liveConfig
                ? `Feed: ${liveConfig.provider}${liveConfig.provider === "yahoo_demo" ? " (personal demo)" : ""}`
                : "No live feed configured"}
            </span>
          </div>
        </header>
        <div className="content collection-content">
          <section className="welcome">
            <div>
              <p className="eyebrow">MARKETS</p>
              <h1>Find &amp; track an NSE company</h1>
              <p>Search NSE companies by symbol, ISIN, or name to inspect live quotes, charts, and technical indicators.</p>
            </div>
          </section>

          <div className="data-note">
            <Search size={14} />
            <span>
              {liveConfig
                ? liveConfig.provider === "yahoo_demo"
                  ? "Connected to personal demo feed (yahoo_demo, ₹0). Quotes and charts are for single-user demo only."
                  : `Connected to ${liveConfig.provider} NSE market feed.`
                : "Search results require an approved, current security master or a configured MARKET_DATA_PROVIDER."}
            </span>
          </div>

          <form action="/markets" method="get" className="markets-search">
            <label className="field-label" htmlFor="market-query">
              Company, trading symbol, or ISIN
              <input
                id="market-query"
                name="q"
                defaultValue={query}
                minLength={2}
                maxLength={80}
                required
                placeholder="e.g. RELIANCE, TCS, HDFCBANK, INE002A01018"
              />
            </label>
            <button className="button-primary" type="submit">
              <Search size={14} />
              Search
            </button>
          </form>

          {liveConfig && !query && <MarketsExplore />}

          {query && query.length < 2 && <p className="collection-notice">Enter at least two characters to search.</p>}
          {query.length > 80 && <p className="collection-notice">Search terms must be 80 characters or fewer.</p>}

          {view?.kind === "stored" && view.result.status === "unavailable" && (
            <section className="portfolio-panel collection-state">
              <div className="empty-copy">
                <strong>Not available</strong>
                <p>{view.result.reason}</p>
              </div>
            </section>
          )}

          {view?.kind === "stored" && view.result.status === "ready" && (
            <section className="collection-list">
              <div className="section-head">
                <div>
                  <h2 className="section-title">Matching provider records</h2>
                  <p className="section-sub">As of {view.result.asOf} · NSE coverage depends on the approved source</p>
                </div>
              </div>
              {view.result.matches.length === 0 ? (
                <div className="portfolio-panel collection-state">
                  <div className="empty-copy">
                    <strong>No match in current source records</strong>
                    <p>Check the name, symbol, or ISIN. Coverage may be incomplete.</p>
                  </div>
                </div>
              ) : (
                <div className="collection-items">
                  {view.result.matches.map((item) => (
                    <Link
                      className="collection-item market-result"
                      href={`/markets/${encodeURIComponent(item.securityId)}`}
                      key={item.securityId}
                    >
                      <div className="empty-icon">
                        <TrendingUp size={17} />
                      </div>
                      <div className="empty-copy">
                        <strong>{item.companyName}</strong>
                        <p>
                          {item.symbol} · {item.isin ?? "ISIN not available"} · {item.provider} · updated{" "}
                          {new Date(item.retrievedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
                        </p>
                      </div>
                      <span className="collection-private">View details</span>
                    </Link>
                  ))}
                </div>
              )}
              {view.result.truncated && <p className="field-help">Showing the first 20 matches. Refine your search.</p>}
            </section>
          )}

          {view?.kind === "live" && (
            <section className="collection-list">
              <div className="section-head">
                <div>
                  <h2 className="section-title">Matching NSE equities</h2>
                  <p className="section-sub">
                    As of {view.asOf} · Provider: {view.provider}
                    {view.isDemoMode ? " (Personal Demo)" : ""}
                  </p>
                </div>
              </div>
              {view.matches.length === 0 ? (
                <div className="portfolio-panel collection-state">
                  <div className="empty-copy">
                    <strong>No matching NSE equities found</strong>
                    <p>Try an NSE symbol like RELIANCE, TCS, INFY, or a valid ISIN.</p>
                  </div>
                </div>
              ) : (
                <div className="collection-items">
                  {view.matches.map((item) => (
                    <Link
                      className="collection-item market-result"
                      href={`/markets/${encodeURIComponent(item.symbol)}`}
                      key={item.securityId}
                    >
                      <div className="empty-icon">
                        <TrendingUp size={17} />
                      </div>
                      <div className="empty-copy">
                        <strong>{item.companyName}</strong>
                        <p>
                          {item.symbol}
                          {item.sector ? ` · ${item.sector}` : ""}
                          {item.isin ? ` · ${item.isin}` : ""} · {item.provider}
                        </p>
                      </div>
                      <span className="collection-private">Track live</span>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
