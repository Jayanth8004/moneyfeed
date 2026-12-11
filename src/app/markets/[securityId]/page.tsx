import Link from "next/link";
import { headers } from "next/headers";
import { ArrowLeft, Bookmark, TrendingUp } from "lucide-react";
import { db, dbReady } from "@backend/db";
import { getStoredStockDetail, type StoredStockDetail } from "@backend/market/stored-stock-detail";
import { allowPublicRequest } from "@backend/lib/api-rate-limit";
import { trustedClientAddress } from "@backend/lib/trusted-client-address";
import { withTtlCache } from "@backend/lib/ttl-cache";
import { createLiveMarketProvider, getLiveProviderConfig, type LiveHistoryBundle } from "@backend/market/live-provider";
import { calculateTechnicalFeatures } from "@backend/quant/technical-features";
import { fetchLiveStockNews, type LiveNewsHeadline } from "@backend/news/live-rss";
import { AppSidebar } from "@frontend/components/app-sidebar";
import { LiveStockTracker } from "@frontend/components/live-stock-tracker";

export const dynamic = "force-dynamic";

function inr(value: string): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(Number(value));
}

function CloseChart({ history }: { history: Array<{ tradingDate: string; closeRupees: string }> }) {
  const values = history.map((item) => Number(item.closeRupees));
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const span = Math.max(maximum - minimum, 0.01);
  const points = values
    .map((value, index) => `${28 + (index * 584) / Math.max(1, values.length - 1)},${155 - ((value - minimum) / span) * 115}`)
    .join(" ");
  return (
    <div className="stock-chart">
      <svg viewBox="0 0 640 190" role="img" aria-label={`Dated closing prices from ${history[0].tradingDate} to ${history.at(-1)!.tradingDate}`}>
        <line x1="28" x2="612" y1="155" y2="155" stroke="var(--line)" />
        {values.length > 1 ? (
          <polyline fill="none" stroke="var(--green)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" points={points} />
        ) : (
          <circle cx="28" cy="155" r="4" fill="var(--green)" />
        )}
      </svg>
      <div className="stock-chart-labels">
        <span>{history[0].tradingDate}</span>
        <span>Observed unadjusted closes · {history.length} dates</span>
        <span>{history.at(-1)!.tradingDate}</span>
      </div>
    </div>
  );
}

export default async function StockPage({ params }: { params: Promise<{ securityId: string }> }) {
  const { securityId } = await params;
  await dbReady;
  const decodedId = decodeURIComponent(securityId);
  const liveConfig = getLiveProviderConfig();

  let detail: StoredStockDetail = { status: "unavailable", reason: "Market data is not configured yet." };
  let liveBundle: LiveHistoryBundle | null = null;
  let liveNews: LiveNewsHeadline[] = [];
  let rateBlocked = false;

  let storedPromise: Promise<StoredStockDetail> | null = null;
  if (db) {
    try {
      const address = trustedClientAddress(
        await headers(),
        process.env.AUTH_CLIENT_IP_HEADER,
        process.env.NODE_ENV === "production",
      );
      const secret = process.env.BETTER_AUTH_SECRET;
      if (!address || !secret || secret.length < 32) {
        detail = { status: "unavailable", reason: "Market data is temporarily unavailable." };
      } else if (!(await allowPublicRequest(db, "stock-detail", address, secret, new Date(), 60)).allowed) {
        detail = { status: "unavailable", reason: "Too many stock requests. Try again shortly." };
        rateBlocked = true;
      } else {
        storedPromise = getStoredStockDetail(db, decodedId);
      }
    } catch {
      detail = { status: "unavailable", reason: "Market data is temporarily unavailable." };
    }
  }

  const shouldTryLive = !rateBlocked && Boolean(liveConfig);
  const [storedResult, liveResult, newsResult] = await Promise.all([
    storedPromise ? storedPromise.catch(() => detail) : Promise.resolve(detail),
    shouldTryLive && liveConfig
      ? createLiveMarketProvider(liveConfig).fetchLiveHistoryAndQuote(decodedId, "1y").catch(() => null)
      : Promise.resolve(null),
    shouldTryLive
      ? withTtlCache(`news-stock:${decodedId.toUpperCase()}`, 120_000, true, () =>
          fetchLiveStockNews(decodedId, fetch, 5),
        ).catch(() => [])
      : Promise.resolve([]),
  ]);

  detail = storedResult;
  if (detail.status !== "ready" && liveConfig && !rateBlocked) {
    liveBundle = liveResult;
    liveNews = newsResult;
    if (!liveBundle) {
      detail = { status: "unavailable", reason: `Could not fetch live NSE market data for ${decodedId}.` };
    }
  }

  const tomorrowCutoff = liveBundle
    ? new Date(Date.parse(liveBundle.quote.retrievedAt) + 86_400_000).toISOString().slice(0, 10) + "T23:59:59.000Z"
    : "";
  const liveTechnicals =
    liveBundle && liveBundle.bars.length >= 2
      ? calculateTechnicalFeatures({
          bars: liveBundle.bars,
          cutoff: tomorrowCutoff,
          providerInstrumentId: liveBundle.quote.symbol,
        })
      : null;

  return (
    <div className="app-shell">
      <AppSidebar />
      <main className="main-area">
        <header className="topbar">
          <div className="crumb">
            MoneyFeed <span style={{ color: "#c0c8c3", padding: "0 8px" }}>/</span>{" "}
            <Link href="/markets">Markets</Link> <span style={{ color: "#c0c8c3", padding: "0 8px" }}>/</span>{" "}
            <strong>{liveBundle ? liveBundle.quote.symbol : detail.status === "ready" ? detail.symbol : "Stock"}</strong>
          </div>
        </header>
        <div className="content collection-content stock-content">
          <Link href="/markets" className="text-link stock-back">
            <ArrowLeft size={14} />
            Back to Markets
          </Link>

          {liveBundle ? (
            <LiveStockTracker
              symbol={liveBundle.quote.symbol}
              initialQuote={liveBundle.quote}
              initialHistory={liveBundle.bars.map((bar) => ({
                tradingDate: bar.tradingDate,
                open: bar.open,
                high: bar.high,
                low: bar.low,
                close: bar.close,
                volume: bar.volume,
                adjustmentBasis: bar.adjustmentBasis,
              }))}
              initialTechnicals={liveTechnicals?.status === "ready" ? liveTechnicals.features : null}
              initialNews={liveNews}
              isin={/^IN[A-Z0-9]{9}[0-9]$/.test(decodedId.toUpperCase()) ? decodedId.toUpperCase() : null}
            />
          ) : detail.status === "unavailable" ? (
            <section className="stock-card stock-unavailable">
              <div className="empty-icon">
                <TrendingUp size={18} />
              </div>
              <div>
                <p className="eyebrow">STOCK DETAIL</p>
                <h1>Not available</h1>
                <p>Moneyfeed cannot verify this NSE security right now.</p>
                <p className="field-help">{detail.reason}</p>
              </div>
            </section>
          ) : (
            <>
              <section className="stock-header">
                <div>
                  <p className="eyebrow">NSE EQUITY · {detail.symbol}</p>
                  <h1>{detail.companyName}</h1>
                  <p>
                    {detail.isin ?? "ISIN not available"} · Identity from {detail.identityProvider} · retrieved{" "}
                    {new Date(detail.identityRetrievedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
                  </p>
                </div>
                {detail.isin && (
                  <Link
                    className="button-secondary"
                    href={`/watchlist?isin=${encodeURIComponent(detail.isin)}&issuer=${encodeURIComponent(detail.companyName)}`}
                  >
                    <Bookmark size={15} />
                    Add to watchlist
                  </Link>
                )}
              </section>
              <section className="stock-card">
                <div className="stock-price-head">
                  <div>
                    <p className="eyebrow">LATEST AVAILABLE CLOSE</p>
                    {detail.price.status === "ready" ? (
                      <>
                        <h2>{inr(detail.price.latest.closeRupees)}</h2>
                        <p>
                          {detail.price.latest.tradingDate} · {detail.price.latest.provider} · retrieved{" "}
                          {new Date(detail.price.latest.retrievedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
                        </p>
                      </>
                    ) : (
                      <>
                        <h2>Not available</h2>
                        <p>{detail.price.reason}</p>
                      </>
                    )}
                  </div>
                  <span className="collection-private">Dated close, not live price</span>
                </div>
                {detail.price.status === "ready" && (
                  <>
                    <CloseChart history={detail.price.history} />
                    <p className="field-help">
                      These are observed unadjusted daily closes. Corporate actions, calendar completeness, and total-return treatment require separate validation.
                    </p>
                  </>
                )}
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
