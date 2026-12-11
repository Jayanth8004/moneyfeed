"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Bookmark, BriefcaseBusiness, Plus, ShieldCheck, WalletCards } from "lucide-react";
import { authClient } from "@frontend/lib/auth-client";
import { PortfolioLots } from "@frontend/components/portfolio-lots";
import { WatchlistItems } from "@frontend/components/watchlist-items";
import { AppSidebar } from "@frontend/components/app-sidebar";

type Collection = { id: string; name: string; createdAt: string; updatedAt: string };
type CollectionKind = "watchlists" | "portfolios";

export function CollectionWorkspace({
  kind,
  prefill,
}: {
  kind: CollectionKind;
  prefill?: { isin: string; issuerLabel: string };
}) {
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
      .then((items) => {
        if (!cancelled) {
          setCollections(items);
          setNotice("");
          if (kind === "watchlists" && prefill && items.length) {
            setSelectedWatchlistId((current) => current ?? items[0].id);
          }
        }
      })
      .catch(() => {
        if (!cancelled) setNotice("Data temporarily unavailable. Try again in a moment.");
      })
      .finally(() => {
        if (!cancelled) setLoadedUserId(ownerUserId);
      });
    return () => {
      cancelled = true;
    };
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
      <AppSidebar />
      <main className="main-area">
        <header className="topbar">
          <div className="crumb">
            MoneyFeed <span style={{ color: "#c0c8c3", padding: "0 8px" }}>/</span> <strong>{title}</strong>
          </div>
          <div className="top-actions">
            <span className="data-source-label">
              <BriefcaseBusiness size={14} /> Account data is private
            </span>
          </div>
        </header>
        <div className="content collection-content">
          <section className="welcome">
            <div>
              <p className="eyebrow">YOUR ACCOUNT</p>
              <h1>{title}</h1>
              <p>
                {kind === "watchlists"
                  ? "Keep the NSE companies you follow together with live price tracking."
                  : "Organize your investments, live valuation, risk checks, and tax records."}
              </p>
            </div>
          </section>

          {sessionPending ? (
            <div className="portfolio-panel collection-state">Checking your sign-in…</div>
          ) : !session ? (
            <section className="portfolio-panel collection-state">
              <div className="empty-icon">
                <ShieldCheck size={18} />
              </div>
              <div className="empty-copy">
                <strong>Sign in to access your {kind === "watchlists" ? "watchlists" : "portfolio"}</strong>
                <p>These records belong to your account and are visible only after you sign in.</p>
              </div>
              <div className="portfolio-actions">
                <Link className="button-primary" href="/login">
                  Sign in
                </Link>
                <Link className="button-secondary" href="/signup">
                  Create account
                </Link>
              </div>
            </section>
          ) : (
            <>
              <form className="collection-create" onSubmit={createCollection}>
                <label className="field-label" htmlFor="collection-name">
                  Create a {kind === "watchlists" ? "watchlist" : "portfolio"}
                  <input
                    id="collection-name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    maxLength={80}
                    required
                    placeholder={kind === "watchlists" ? "e.g. Long-term research" : "e.g. My investments"}
                  />
                </label>
                <button className="button-primary" type="submit" disabled={saving || name.trim().length === 0}>
                  <Plus size={14} />
                  {saving ? "Saving…" : "Create"}
                </button>
              </form>
              {notice && (
                <p className="collection-notice" role="status">
                  {notice}
                </p>
              )}
              <section className="collection-list" aria-labelledby="collection-list-title">
                <div className="section-head">
                  <div>
                    <h2 className="section-title" id="collection-list-title">
                      Your {kind}
                    </h2>
                    <p className="section-sub">Private to your MoneyFeed account</p>
                  </div>
                </div>
                {loading ? (
                  <div className="portfolio-panel collection-state">Loading your saved items…</div>
                ) : visibleCollections.length === 0 ? (
                  <div className="portfolio-panel collection-state">
                    <div className="empty-icon">
                      {kind === "watchlists" ? <Bookmark size={18} /> : <WalletCards size={18} />}
                    </div>
                    <div className="empty-copy">
                      <strong>{kind === "watchlists" ? "No watchlists yet" : "No portfolios yet"}</strong>
                      <p>
                        {kind === "watchlists"
                          ? "Create a watchlist above to save your own ISIN references."
                          : "Create a portfolio above to record your own purchase lots."}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="collection-items">
                    {visibleCollections.map((item) => (
                      <article className="collection-item" key={item.id}>
                        <div className="empty-icon">
                          {kind === "watchlists" ? <Bookmark size={17} /> : <WalletCards size={17} />}
                        </div>
                        <div className="empty-copy">
                          <strong>{item.name}</strong>
                          <p>
                            {kind === "watchlists"
                              ? "Saved ISIN references with live quote lookup when feed is enabled."
                              : "Record purchase lots, sales, live valuation, and run risk/optimizer checks."}
                          </p>
                        </div>
                        {kind === "portfolios" ? (
                          <button
                            type="button"
                            className="button-secondary"
                            onClick={() => setSelectedPortfolioId((current) => (current === item.id ? null : item.id))}
                            aria-expanded={selectedPortfolioId === item.id}
                          >
                            {selectedPortfolioId === item.id ? "Close" : "View lots"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="button-secondary"
                            onClick={() => setSelectedWatchlistId((current) => (current === item.id ? null : item.id))}
                            aria-expanded={selectedWatchlistId === item.id}
                          >
                            {selectedWatchlistId === item.id ? "Close" : "View entries"}
                          </button>
                        )}
                        <span className="collection-private">Private</span>
                      </article>
                    ))}
                  </div>
                )}
              </section>
              {kind === "portfolios" && session && selectedPortfolioId && visibleCollections.some((item) => item.id === selectedPortfolioId) && (
                <PortfolioLots
                  key={`${session.user.id}:${selectedPortfolioId}`}
                  portfolioId={selectedPortfolioId}
                  portfolioName={visibleCollections.find((item) => item.id === selectedPortfolioId)!.name}
                  ownerUserId={session.user.id}
                />
              )}
              {kind === "watchlists" && session && selectedWatchlistId && visibleCollections.some((item) => item.id === selectedWatchlistId) && (
                <WatchlistItems
                  key={`${session.user.id}:${selectedWatchlistId}`}
                  watchlistId={selectedWatchlistId}
                  watchlistName={visibleCollections.find((item) => item.id === selectedWatchlistId)!.name}
                  ownerUserId={session.user.id}
                  prefill={prefill}
                />
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
