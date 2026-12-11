import Link from "next/link";
import { headers } from "next/headers";
import { Activity, ArrowLeft, Bookmark, Calculator, Compass, MessageCircle, TrendingUp, WalletCards } from "lucide-react";
import { db } from "@/db";
import { getStoredStockDetail, type StoredStockDetail } from "@/market/stored-stock-detail";
import { allowPublicRequest } from "@/lib/api-rate-limit";
import { trustedClientAddress } from "@/lib/trusted-client-address";

const navigation = [
  { label: "Home", href: "/", icon: Compass },
  { label: "Markets", href: "/markets", icon: TrendingUp },
  { label: "Watchlist", href: "/watchlist", icon: Bookmark },
  { label: "My Portfolio", href: "/portfolio", icon: WalletCards },
  { label: "Tax", href: "/tax", icon: Calculator },
  { label: "AI Assistant", icon: MessageCircle },
];

function inr(value: string): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR",
    minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(Number(value));
}

function CloseChart({ history }: { history: Array<{ tradingDate: string; closeRupees: string }> }) {
  const values = history.map((item) => Number(item.closeRupees));
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const span = Math.max(maximum - minimum, 0.01);
  const points = values.map((value, index) => `${28 + index * 584 / Math.max(1, values.length - 1)},${155 - (value - minimum) / span * 115}`).join(" ");
  return <div className="stock-chart">
    <svg viewBox="0 0 640 190" role="img" aria-label={`Dated closing prices from ${history[0].tradingDate} to ${history.at(-1)!.tradingDate}`}>
      <line x1="28" x2="612" y1="155" y2="155" stroke="var(--line)" />
      {values.length > 1 ? <polyline fill="none" stroke="var(--green)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" points={points} /> :
        <circle cx="28" cy="155" r="4" fill="var(--green)" />}
    </svg>
    <div className="stock-chart-labels"><span>{history[0].tradingDate}</span><span>Observed unadjusted closes · {history.length} dates</span><span>{history.at(-1)!.tradingDate}</span></div>
  </div>;
}

export default async function StockPage({ params }: { params: Promise<{ securityId: string }> }) {
  const { securityId } = await params;
  let detail: StoredStockDetail;
  if (!db) detail = { status: "unavailable", reason: "Market data is not configured yet." };
  else {
    try {
      const address = trustedClientAddress(await headers(), process.env.AUTH_CLIENT_IP_HEADER,
        process.env.NODE_ENV === "production");
      const secret = process.env.BETTER_AUTH_SECRET;
      if (!address || !secret || secret.length < 32)
        detail = { status: "unavailable", reason: "Market data is temporarily unavailable." };
      else if (!(await allowPublicRequest(db, "stock-detail", address, secret, new Date(), 60)).allowed)
        detail = { status: "unavailable", reason: "Too many stock requests. Try again shortly." };
      else detail = await getStoredStockDetail(db, securityId);
    }
    catch { detail = { status: "unavailable", reason: "Market data is temporarily unavailable." }; }
  }
  return <div className="app-shell">
    <aside className="sidebar">
      <Link className="brand" href="/"><div className="brand-mark"><Activity size={19} strokeWidth={2.5} /></div><div className="brand-name">money<span>feed</span></div></Link>
      <div className="nav-label">Workspace</div>
      <nav className="nav-list" aria-label="Primary navigation">
        {navigation.map(({ label, href, icon: Icon }) => href ? <Link key={label} href={href}
          className={`nav-item ${label === "Markets" ? "active" : ""}`} aria-current={label === "Markets" ? "page" : undefined}>
          <Icon size={17} strokeWidth={1.8} /><span>{label}</span></Link> :
          <span key={label} className="nav-item nav-item-disabled" aria-disabled="true"><Icon size={17} strokeWidth={1.8} /><span>{label}</span></span>)}
      </nav>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="crumb">Moneyfeed <span style={{ color: "#c0c8c3", padding: "0 8px" }}>/</span> <Link href="/markets">Markets</Link> <span style={{ color: "#c0c8c3", padding: "0 8px" }}>/</span> <strong>Stock</strong></div></header>
      <div className="content collection-content stock-content">
        <Link href="/markets" className="text-link stock-back"><ArrowLeft size={14} />Back to Markets</Link>
        {detail.status === "unavailable" ? <section className="stock-card stock-unavailable"><div className="empty-icon"><TrendingUp size={18} /></div><div><p className="eyebrow">STOCK DETAIL</p><h1>Not available</h1><p>Moneyfeed cannot verify this NSE security right now.</p><p className="field-help">{detail.reason}</p></div></section> : <>
          <section className="stock-header"><div><p className="eyebrow">NSE EQUITY · {detail.symbol}</p><h1>{detail.companyName}</h1><p>{detail.isin ?? "ISIN not available"} · Identity from {detail.identityProvider} · retrieved {new Date(detail.identityRetrievedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</p></div>{detail.isin && <Link className="button-secondary" href={`/watchlist?isin=${encodeURIComponent(detail.isin)}&issuer=${encodeURIComponent(detail.companyName)}`}><Bookmark size={15} />Add to watchlist</Link>}</section>
          <section className="stock-card"><div className="stock-price-head"><div><p className="eyebrow">LATEST AVAILABLE CLOSE</p>
            {detail.price.status === "ready" ? <><h2>{inr(detail.price.latest.closeRupees)}</h2><p>{detail.price.latest.tradingDate} · {detail.price.latest.provider} · retrieved {new Date(detail.price.latest.retrievedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</p></> :
              <><h2>Not available</h2><p>{detail.price.reason}</p></>}
            </div><span className="collection-private">Dated close, not live price</span></div>
            {detail.price.status === "ready" && <><CloseChart history={detail.price.history} /><p className="field-help">These are observed unadjusted daily closes. Corporate actions, calendar completeness, and total-return treatment require separate validation.</p></>}
          </section>
          <div className="stock-analysis-grid"><section className="stock-card"><p className="eyebrow">TODAY</p><h3>No reliable signal</h3><p>Directional analysis has not passed its data and model checks.</p></section><section className="stock-card"><p className="eyebrow">NEXT TRADING DAY</p><h3>No reliable signal</h3><p>No validated next-session prediction is published.</p></section></div>
          <div className="stock-analysis-grid"><section className="stock-card"><p className="eyebrow">WHY IT COULD RISE</p><h3>Not available</h3><p>Verified company, sector, macro, and technical evidence is not connected.</p></section><section className="stock-card"><p className="eyebrow">WHY IT COULD FALL</p><h3>Not available</h3><p>Moneyfeed will show risk factors when each can be traced to evidence.</p></section></div>
          <section className="stock-card"><p className="eyebrow">NEWS &amp; HISTORICAL EVIDENCE</p><h3>Not available</h3><p>No approved news feed or validated event study is connected for this security.</p></section>
        </>}
      </div>
    </main>
  </div>;
}
