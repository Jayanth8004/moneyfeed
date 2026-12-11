import Link from "next/link";
import { headers } from "next/headers";
import { Activity, Bookmark, Calculator, Compass, MessageCircle, Search, TrendingUp, WalletCards } from "lucide-react";
import { db } from "@/db";
import { searchStoredSecurities, type SecuritySearchResult } from "@/market/search-stored-securities";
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

export default async function MarketsPage({ searchParams }: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const parameter = (await searchParams).q;
  const query = typeof parameter === "string" ? parameter.trim() : "";
  let result: SecuritySearchResult | null = null;
  if (query.length >= 2 && query.length <= 80) {
    if (!db) result = { status: "unavailable", reason: "Security search is not configured yet." };
    else {
      try {
        const address = trustedClientAddress(await headers(), process.env.AUTH_CLIENT_IP_HEADER,
          process.env.NODE_ENV === "production");
        const secret = process.env.BETTER_AUTH_SECRET;
        if (!address || !secret || secret.length < 32)
          result = { status: "unavailable", reason: "Security search is temporarily unavailable." };
        else if (!(await allowPublicRequest(db, "market-search", address, secret)).allowed)
          result = { status: "unavailable", reason: "Too many searches. Try again shortly." };
        else result = await searchStoredSecurities(db, query);
      }
      catch { result = { status: "unavailable", reason: "Security search is temporarily unavailable." }; }
    }
  }
  return <div className="app-shell">
    <aside className="sidebar">
      <Link className="brand" href="/"><div className="brand-mark"><Activity size={19} strokeWidth={2.5} /></div><div className="brand-name">money<span>feed</span></div></Link>
      <div className="nav-label">Workspace</div>
      <nav className="nav-list" aria-label="Primary navigation">
        {navigation.map(({ label, href, icon: Icon }) => href ?
          <Link key={label} href={href} className={`nav-item ${label === "Markets" ? "active" : ""}`} aria-current={label === "Markets" ? "page" : undefined}><Icon size={17} strokeWidth={1.8} /><span>{label}</span></Link> :
          <span key={label} className="nav-item nav-item-disabled" aria-disabled="true"><Icon size={17} strokeWidth={1.8} /><span>{label}</span></span>)}
      </nav>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="crumb">Moneyfeed <span style={{ color: "#c0c8c3", padding: "0 8px" }}>/</span> <strong>Markets</strong></div></header>
      <div className="content collection-content">
        <section className="welcome"><div><p className="eyebrow">MARKETS</p><h1>Find an NSE company</h1><p>Search verified provider records by symbol, ISIN, or company name when a permitted source is available.</p></div></section>
        <div className="data-note"><Search size={14} /><span>Search results require an approved, current security master. Price, news, and model signals have separate evidence requirements.</span></div>
        <form action="/markets" method="get" className="markets-search"><label className="field-label" htmlFor="market-query">Company, trading symbol, or ISIN<input id="market-query" name="q" defaultValue={query} minLength={2} maxLength={80} required placeholder="Enter at least two characters" /></label><button className="button-primary" type="submit"><Search size={14} />Search</button></form>
        {query && query.length < 2 && <p className="collection-notice">Enter at least two characters to search.</p>}
        {query.length > 80 && <p className="collection-notice">Search terms must be 80 characters or fewer.</p>}
        {result?.status === "unavailable" && <section className="portfolio-panel collection-state"><div className="empty-copy"><strong>Not available</strong><p>{result.reason}</p></div></section>}
        {result?.status === "ready" && <section className="collection-list"><div className="section-head"><div><h2 className="section-title">Matching provider records</h2><p className="section-sub">As of {result.asOf} · NSE coverage depends on the approved source</p></div></div>
          {result.matches.length === 0 ? <div className="portfolio-panel collection-state"><div className="empty-copy"><strong>No match in current source records</strong><p>Check the name, symbol, or ISIN. Coverage may be incomplete.</p></div></div> :
            <div className="collection-items">{result.matches.map((item) => <Link className="collection-item market-result" href={`/markets/${encodeURIComponent(item.securityId)}`} key={item.securityId}><div className="empty-icon"><TrendingUp size={17} /></div><div className="empty-copy"><strong>{item.companyName}</strong><p>{item.symbol} · {item.isin ?? "ISIN not available"} · {item.provider} · updated {new Date(item.retrievedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</p></div><span className="collection-private">View details</span></Link>)}</div>}
          {result.truncated && <p className="field-help">Showing the first 20 matches. Refine your search.</p>}
        </section>}
      </div>
    </main>
  </div>;
}
