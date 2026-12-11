"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import type { LiveQuote } from "@backend/market/live-provider";

type Item = { id: string; isin: string; issuerLabel: string; createdAt: string };

function formatInr(value: number): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
}

export function WatchlistItems({
  watchlistId,
  watchlistName,
  ownerUserId,
  prefill,
}: {
  watchlistId: string;
  watchlistName: string;
  ownerUserId: string;
  prefill?: { isin: string; issuerLabel: string };
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [isin, setIsin] = useState(prefill?.isin ?? "");
  const [issuerLabel, setIssuerLabel] = useState(prefill?.issuerLabel ?? "");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [quotes, setQuotes] = useState<Record<string, LiveQuote>>({});
  const [refreshingQuotes, setRefreshingQuotes] = useState(false);
  const path = `/api/watchlists/${encodeURIComponent(watchlistId)}/items`;

  useEffect(() => {
    let cancelled = false;
    void fetch(path, { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Watchlist unavailable.");
        return result.items as Item[];
      })
      .then((saved) => {
        if (!cancelled) setItems(saved);
      })
      .catch(() => {
        if (!cancelled) setNotice("Watchlist entries are temporarily unavailable.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [path, ownerUserId]);

  async function refreshLiveQuotes(entries: Item[]) {
    if (entries.length === 0) return;
    setRefreshingQuotes(true);
    try {
      const symbols = entries.map((item) => item.isin).join(",");
      const response = await fetch(`/api/markets/live?symbols=${encodeURIComponent(symbols)}`, {
        cache: "no-store",
      });
      if (!response.ok) return;
      const body = await response.json() as {
        status: string;
        quotes?: Array<{ query: string; status: string; quote?: LiveQuote }>;
      };
      if (body.status === "ready" && body.quotes) {
        const map: Record<string, LiveQuote> = {};
        for (const row of body.quotes) {
          if (row.status === "ready" && row.quote) {
            map[row.query] = row.quote;
          }
        }
        setQuotes(map);
      }
    } catch {
      // Fail gracefully to unavailable state per entry.
    } finally {
      setRefreshingQuotes(false);
    }
  }

  useEffect(() => {
    if (items.length === 0) return;
    let active = true;
    const symbols = items.map((item) => item.isin).join(",");
    void fetch(`/api/markets/live?symbols=${encodeURIComponent(symbols)}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as {
          status: string;
          quotes?: Array<{ query: string; status: string; quote?: LiveQuote }>;
        };
      })
      .then((body) => {
        if (!active || !body || body.status !== "ready" || !body.quotes) return;
        const map: Record<string, LiveQuote> = {};
        for (const row of body.quotes) {
          if (row.status === "ready" && row.quote) map[row.query] = row.quote;
        }
        setQuotes(map);
      })
      .catch(() => {
        // Fail gracefully per entry.
      });
    return () => {
      active = false;
    };
  }, [items]);

  async function addItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setNotice("");
    try {
      const response = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isin, issuerLabel }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not add this entry.");
      setItems((current) => [...current, result.item as Item]);
      setIsin("");
      setIssuerLabel("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not add this entry.");
    } finally {
      setSaving(false);
    }
  }

  async function removeItem(itemId: string) {
    setRemovingId(itemId);
    setNotice("");
    try {
      const response = await fetch(path, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ itemId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not remove this entry.");
      setItems((current) => current.filter((item) => item.id !== itemId));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not remove this entry.");
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <section className="lots-panel" aria-label={`${watchlistName} entries`}>
      <div className="section-head">
        <div>
          <h2 className="section-title">{watchlistName}</h2>
          <p className="section-sub">Your saved ISIN references · live quotes shown when a market feed is active</p>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            className="button-secondary"
            disabled={refreshingQuotes}
            onClick={() => void refreshLiveQuotes(items)}
          >
            <RefreshCw size={13} className={refreshingQuotes ? "spin-icon" : ""} />
            Refresh quotes
          </button>
        )}
      </div>
      <form className="lot-form" onSubmit={addItem}>
        <label className="field-label">
          ISIN
          <input
            required
            maxLength={12}
            value={isin}
            onChange={(event) => setIsin(event.target.value.toUpperCase())}
            placeholder="INE002A01018"
          />
        </label>
        <label className="field-label">
          Issuer label
          <input
            required
            maxLength={120}
            value={issuerLabel}
            onChange={(event) => setIssuerLabel(event.target.value)}
            placeholder="Name from your records"
          />
        </label>
        <button className="button-primary" type="submit" disabled={saving || !isin.trim() || !issuerLabel.trim()}>
          <Plus size={14} />
          {saving ? "Saving…" : "Add entry"}
        </button>
      </form>
      <p className="field-help">
        Review the details before saving. Watchlist entries remain your saved references; any market values come from the configured provider with retrieval timestamp.
      </p>
      {notice && (
        <p className="collection-notice" role="status">
          {notice}
        </p>
      )}
      {loading ? (
        <p className="lot-empty">Loading entries…</p>
      ) : items.length === 0 ? (
        <p className="lot-empty">No entries in this watchlist yet.</p>
      ) : (
        <div className="lot-list">
          {items.map((item) => {
            const live = quotes[item.isin];
            const up = (live?.change ?? 0) >= 0;
            return (
              <div className="lot-row" key={item.id}>
                <div>
                  <strong>{item.issuerLabel}</strong>
                  <span>
                    {item.isin}
                    {live ? ` · NSE:${live.symbol} · ${live.provider}` : " · User-entered identity"}
                  </span>
                </div>
                <div className="lot-amount">
                  {live ? (
                    <>
                      <strong>{formatInr(live.price)}</strong>
                      <span style={{ color: up ? "var(--green)" : "#b84032" }}>
                        {live.changePercent != null ? `${up ? "+" : ""}${live.changePercent.toFixed(2)}%` : "—"} ·{" "}
                        <Link href={`/markets/${encodeURIComponent(live.symbol)}`} style={{ textDecoration: "underline" }}>
                          Track live
                        </Link>
                      </span>
                    </>
                  ) : (
                    <>
                      <strong>Not available</strong>
                      <span>Market data and signal</span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove ${item.issuerLabel}`}
                  title="Remove entry"
                  disabled={removingId === item.id}
                  onClick={() => void removeItem(item.id)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
