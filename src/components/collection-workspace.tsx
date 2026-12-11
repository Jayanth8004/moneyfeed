"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, Bookmark, BriefcaseBusiness, Calculator, Compass, LogOut, MessageCircle, Plus, ShieldCheck, TrendingUp, WalletCards } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { PortfolioLots } from "@/components/portfolio-lots";
import { WatchlistItems } from "@/components/watchlist-items";

type Collection = { id: string; name: string; createdAt: string; updatedAt: string };
type CollectionKind = "watchlists" | "portfolios";

const navigation = [
  { label: "Home", href: "/", icon: Compass },
  { label: "Markets", href: "/markets", icon: TrendingUp },
  { label: "Watchlist", href: "/watchlist", icon: Bookmark },
  { label: "My Portfolio", href: "/portfolio", icon: WalletCards },
  { label: "Tax", href: "/tax", icon: Calculator },
  { label: "AI Assistant", icon: MessageCircle },
];

export function CollectionWorkspace({ kind, prefill }: { kind: CollectionKind;
  prefill?: { isin: string; issuerLabel: string } }) {
  const pathname = usePathname();
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const [collections, setCollections] = useState<Collection[]>([]);
  const [name, setName] = useState("");
  const [notice, setNotice] = useState("");
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [selectedPortfolioId, setSelectedPortfolioId] = useState<string | null>(null);
  const [selectedWatchlistId, setSelectedWatchlistId] = useState<string | null>(null);
  const title = kind === "watchlists" ? "Watchlist" : "My Portfolio";
  const apiPath = `/api/${kind}`;
  const loading = sessionPending || Boolean(session && loadedUserId !== session.user.id);
  const visibleCollections = session && loadedUserId === session.user.id ? collections : [];

  useEffect(() => {
    if (!session?.user.id) return;
    const ownerUserId = session.user.id;
    let cancelled = false;
    void fetch(apiPath, { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Collection unavailable.");
        return result[kind] as Collection[];
      })
      .then((items) => { if (!cancelled) { setCollections(items); setNotice("");
        if (kind === "watchlists" && prefill && items.length) setSelectedWatchlistId((current) => current ?? items[0].id);
      } })
      .catch(() => { if (!cancelled) setNotice("Data temporarily unavailable. Try again in a moment."); })
      .finally(() => { if (!cancelled) setLoadedUserId(ownerUserId); });
    return () => { cancelled = true; };
  }, [apiPath, kind, prefill, session?.user.id]);

  async function createCollection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setNotice("");
    try {
      const response = await fetch(apiPath, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save this collection.");
      const created = result[kind.slice(0, -1)] as Collection;
      setCollections((current) => [...current, created]);
      if (kind === "watchlists" && prefill) setSelectedWatchlistId(created.id);
      setName("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save this collection.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Activity size={19} strokeWidth={2.5} /></div><div className="brand-name">money<span>feed</span></div></div>
        <div className="nav-label">Workspace</div>
        <nav className="nav-list" aria-label="Primary navigation">
          {navigation.map(({ label, href, icon: Icon }) => href
            ? <Link key={label} href={href} className={`nav-item ${pathname === href ? "active" : ""}`} aria-current={pathname === href ? "page" : undefined}><Icon size={17} strokeWidth={1.8} /><span>{label}</span></Link>
            : <span key={label} className="nav-item nav-item-disabled" aria-disabled="true"><Icon size={17} strokeWidth={1.8} /><span>{label}</span></span>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note"><div className="note-icon"><ShieldCheck size={15} /></div><p><strong>Evidence before estimates.</strong><br />Moneyfeed shows data only when a verified source is available.</p></div>
          <div className="profile-row"><div className="avatar">{session?.user.name?.slice(0, 2).toUpperCase() ?? "MF"}</div><div className="profile-copy"><strong>{session?.user.name ?? "Guest session"}</strong><span>{session?.user.email ?? <Link href="/login" style={{ color: "var(--green)" }}>Sign in to personalize</Link>}</span></div>{session ? <button className="icon-button" aria-label="Sign out" title="Sign out" onClick={() => void authClient.signOut().then(() => window.location.reload())}><LogOut size={15} /></button> : null}</div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar"><div className="crumb">Moneyfeed <span style={{ color: "#c0c8c3", padding: "0 8px" }}>/</span> <strong>{title}</strong></div><div className="top-actions"><span className="data-source-label"><BriefcaseBusiness size={14} /> Account data is private</span></div></header>
        <div className="content collection-content">
          <section className="welcome"><div><p className="eyebrow">YOUR ACCOUNT</p><h1>{title}</h1><p>{kind === "watchlists" ? "Keep the NSE companies you follow together." : "Organize your investments in one private place."}</p></div></section>

          {sessionPending ? <div className="portfolio-panel collection-state">Checking your sign-in…</div> : !session ? (
            <section className="portfolio-panel collection-state"><div className="empty-icon"><ShieldCheck size={18} /></div><div className="empty-copy"><strong>Sign in to access your {kind === "watchlists" ? "watchlists" : "portfolio"}</strong><p>These records belong to your account and are visible only after you sign in.</p></div><div className="portfolio-actions"><Link className="button-primary" href="/login">Sign in</Link><Link className="button-secondary" href="/signup">Create account</Link></div></section>
          ) : (
            <>
              <form className="collection-create" onSubmit={createCollection}>
                <label className="field-label" htmlFor="collection-name">Create a {kind === "watchlists" ? "watchlist" : "portfolio"}<input id="collection-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required placeholder={kind === "watchlists" ? "e.g. Long-term research" : "e.g. My investments"} /></label>
                <button className="button-primary" type="submit" disabled={saving || name.trim().length === 0}><Plus size={14} />{saving ? "Saving…" : "Create"}</button>
              </form>
              {notice && <p className="collection-notice" role="status">{notice}</p>}
              <section className="collection-list" aria-labelledby="collection-list-title">
                <div className="section-head"><div><h2 className="section-title" id="collection-list-title">Your {kind}</h2><p className="section-sub">Private to your Moneyfeed account</p></div></div>
                {loading ? <div className="portfolio-panel collection-state">Loading your saved items…</div> : visibleCollections.length === 0 ? (
                  <div className="portfolio-panel collection-state"><div className="empty-icon">{kind === "watchlists" ? <Bookmark size={18} /> : <WalletCards size={18} />}</div><div className="empty-copy"><strong>{kind === "watchlists" ? "No watchlists yet" : "No portfolios yet"}</strong><p>{kind === "watchlists" ? "Create a watchlist above to save your own ISIN references." : "Create a portfolio above to record your own purchase lots."}</p></div></div>
                ) : (
                  <div className="collection-items">{visibleCollections.map((item) => <article className="collection-item" key={item.id}><div className="empty-icon">{kind === "watchlists" ? <Bookmark size={17} /> : <WalletCards size={17} />}</div><div className="empty-copy"><strong>{item.name}</strong><p>{kind === "watchlists" ? "User-entered ISINs. No verified market data yet." : "Record purchase lots from your statements."}</p></div>{kind === "portfolios" ? <button type="button" className="button-secondary" onClick={() => setSelectedPortfolioId((current) => current === item.id ? null : item.id)} aria-expanded={selectedPortfolioId === item.id}>{selectedPortfolioId === item.id ? "Close" : "View lots"}</button> : <button type="button" className="button-secondary" onClick={() => setSelectedWatchlistId((current) => current === item.id ? null : item.id)} aria-expanded={selectedWatchlistId === item.id}>{selectedWatchlistId === item.id ? "Close" : "View entries"}</button>}<span className="collection-private">Private</span></article>)}</div>
                )}
              </section>
              {kind === "portfolios" && session && selectedPortfolioId && visibleCollections.some((item) => item.id === selectedPortfolioId) && <PortfolioLots key={selectedPortfolioId} portfolioId={selectedPortfolioId} portfolioName={visibleCollections.find((item) => item.id === selectedPortfolioId)!.name} ownerUserId={session.user.id} />}
              {kind === "watchlists" && session && selectedWatchlistId && visibleCollections.some((item) => item.id === selectedWatchlistId) && <WatchlistItems key={`${session.user.id}:${selectedWatchlistId}`} watchlistId={selectedWatchlistId} watchlistName={visibleCollections.find((item) => item.id === selectedWatchlistId)!.name} ownerUserId={session.user.id} prefill={prefill} />}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
