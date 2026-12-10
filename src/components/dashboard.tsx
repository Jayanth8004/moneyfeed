"use client";

import { useState } from "react";
import Link from "next/link";
import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Bell, Bookmark, BriefcaseBusiness, Calculator, CircleHelp, Compass, Globe2, Landmark, LockKeyhole, LogOut, MessageCircle, Search, Settings, ShieldCheck, Sparkles, TrendingUp, WalletCards } from "lucide-react";
import { authClient } from "@/lib/auth-client";

const nav = [
  { label: "Home", icon: Compass },
  { label: "Markets", icon: TrendingUp },
  { label: "Watchlist", href: "/watchlist", icon: Bookmark },
  { label: "My Portfolio", href: "/portfolio", icon: WalletCards },
  { label: "Tax", href: "/tax", icon: Calculator },
  { label: "AI Assistant", icon: MessageCircle },
];

const intelligence = [
  { label: "GLOBAL MARKETS", icon: Globe2, title: "Waiting for a verified feed", detail: "Global market context will appear when a licensed source is connected." },
  { label: "INDIA & MACRO", icon: Landmark, title: "No verified updates yet", detail: "India and macro developments will be linked to their original sources." },
  { label: "COMMODITIES & FX", icon: Activity, title: "Data source not connected", detail: "Oil, gold and currency context will show an as-of time when available." },
];

const signalGroups = [
  { label: "Positive signals", icon: ArrowUpRight },
  { label: "Neutral signals", icon: Activity },
  { label: "Negative signals", icon: ArrowDownRight },
];

export function Dashboard({ today }: { today: string }) {
  const [active, setActive] = useState("Home");
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const { data: session } = authClient.useSession();

  function choose(label: string) {
    setActive(label);
    if (label !== "Home") setNotice(`${label} will be available when its data and account services are connected.`);
    else setNotice("");
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Activity size={19} strokeWidth={2.5} /></div><div className="brand-name">money<span>feed</span></div></div>
        <div className="nav-label">Workspace</div>
        <nav className="nav-list" aria-label="Primary navigation">
          {nav.map(({ label, href, icon: Icon }) => href
            ? <Link key={label} href={href} className="nav-item"><Icon size={17} strokeWidth={1.8} /><span>{label}</span></Link>
            : <button key={label} className={`nav-item ${active === label ? "active" : ""}`} onClick={() => choose(label)} aria-current={active === label ? "page" : undefined}><Icon size={17} strokeWidth={1.8} /><span>{label}</span></button>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note"><div className="note-icon"><ShieldCheck size={15} /></div><p><strong>Evidence before estimates.</strong><br />Moneyfeed shows data only when a verified source is available.</p></div>
          <div className="profile-row"><div className="avatar">{session?.user.name?.slice(0, 2).toUpperCase() ?? "MF"}</div><div className="profile-copy"><strong>{session?.user.name ?? "Guest session"}</strong><span>{session?.user.email ?? <Link href="/login" style={{ color: "var(--green)" }}>Sign in to personalize</Link>}</span></div>{session ? <><Link className="icon-button" href="/settings" aria-label="Settings" title="Settings"><Settings size={15} /></Link><button className="icon-button" aria-label="Sign out" title="Sign out" onClick={() => void authClient.signOut().then(() => window.location.reload())}><LogOut size={15} /></button></> : <CircleHelp size={16} color="#89958e" />}</div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="crumb">Moneyfeed <span style={{ color: "#c0c8c3", padding: "0 8px" }}>/</span> <strong>{active}</strong></div>
          <div className="top-actions">
            <label className="search-box"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search NSE securities" placeholder="Search NSE securities" style={{ border: 0, outline: 0, width: "100%", background: "transparent", color: "var(--ink)", fontSize: 11 }} /></label>
            <button className="icon-button" aria-label="Notifications"><Bell size={16} /></button>
          </div>
        </header>

        <div className="content">
          <section className="welcome">
            <div><p className="eyebrow">{today.toUpperCase()}</p><h1>Good evening. Stay informed.</h1><p>A clearer view of the market starts with reliable information.</p></div>
            <div className="status-pill"><span className="status-dot" />Market status unavailable</div>
          </section>

          <div className="data-note"><LockKeyhole size={14} /><span>Live market and news feeds aren’t connected yet. Nothing on this page is simulated.</span></div>
          {query.trim() && <div className="data-note" style={{ marginTop: 9 }}><Search size={14} /><span>Security search is unavailable until the NSE instrument source is configured.</span></div>}
          {notice && <div className="data-note" style={{ marginTop: 9 }}><Sparkles size={14} /><span>{notice}</span></div>}

          <section>
            <div className="section-head"><div><h2 className="section-title">What matters in the market</h2><p className="section-sub">Important developments, grounded in traceable sources</p></div><span className="text-link" style={{ color: "#a0aaa4" }}>View all <ArrowRight size={13} /></span></div>
            <div className="intel-grid">{intelligence.map(({ label, icon: Icon, title, detail }) => <article className="intel-card" key={label}><div className="intel-top"><div className="intel-icon"><Icon size={15} /></div><span className="intel-tag">{label}</span></div><h3 className="intel-state">{title}</h3><p className="intel-desc">{detail}</p></article>)}</div>
          </section>

          <section>
            <div className="section-head"><div><h2 className="section-title">Market signals</h2><p className="section-sub">Evidence-based directional research, when available</p></div><span className="text-link" style={{ color: "#a0aaa4" }}>Explore markets <ArrowRight size={13} /></span></div>
            <div className="signal-grid">{signalGroups.map(({ label, icon: Icon }) => <article className="signal-card" key={label}><div className="signal-top"><div className="signal-type"><Icon size={15} />{label}</div><span className="count-badge">—</span></div><p className="signal-empty">No reliable signal · market data unavailable</p></article>)}</div>
          </section>

          <section>
            <div className="section-head"><div><h2 className="section-title">Your portfolio</h2><p className="section-sub">Your holdings stay private to your account</p></div><span className="text-link" style={{ color: "#a0aaa4" }}>Portfolio details <ArrowRight size={13} /></span></div>
            <div className="panel portfolio-panel"><div className="portfolio-top"><div><h3 className="portfolio-heading">Portfolio overview</h3><p className="portfolio-kicker">No portfolio connected</p></div><BriefcaseBusiness size={17} color="#8a9890" /></div><div className="portfolio-empty"><div className="empty-art"><WalletCards size={21} /></div><div className="empty-copy"><strong>You haven’t created a portfolio yet.</strong><p>Create or import a portfolio to explore allocation and risk after your account is set up.</p></div><div className="portfolio-actions"><Link className="button-primary" href="/signup">Create account <ArrowRight size={13} /></Link><button className="button-secondary" onClick={() => choose("My Portfolio")}>Learn more</button></div></div></div>
          </section>

          <div className="footer-note"><ShieldCheck size={13} />For research and decision support. Signals and historical estimates are not guarantees of future performance.</div>
        </div>
      </main>
    </div>
  );
}
