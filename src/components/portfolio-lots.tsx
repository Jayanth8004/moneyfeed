"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";

type Lot = {
  id: string;
  isin: string;
  issuerLabel: string;
  acquiredOn: string;
  quantity: number;
  unitCostRupees: string;
};

const initialForm = { isin: "", issuerLabel: "", acquiredOn: "", quantity: "", unitCostRupees: "" };

function rupees(value: string): string {
  const [whole, fraction = ""] = value.split(".");
  return `₹${BigInt(whole).toLocaleString("en-IN")}.${fraction.padEnd(2, "0")}`;
}

export function PortfolioLots({ portfolioId, portfolioName, ownerUserId }: {
  portfolioId: string;
  portfolioName: string;
  ownerUserId: string;
}) {
  const [lots, setLots] = useState<Lot[]>([]);
  const [form, setForm] = useState(initialForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const path = `/api/portfolios/${encodeURIComponent(portfolioId)}/lots`;

  useEffect(() => {
    let cancelled = false;
    void fetch(path, { cache: "no-store" }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Holdings unavailable.");
      return data.lots as Lot[];
    }).then((items) => { if (!cancelled) setLots(items); })
      .catch(() => { if (!cancelled) setNotice("Holdings are temporarily unavailable."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [path, ownerUserId]);

  async function addLot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setNotice("");
    try {
      const response = await fetch(path, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...form, quantity: Number(form.quantity) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save holding.");
      setLots((current) => [...current, data.lot as Lot].sort((a, b) => a.acquiredOn.localeCompare(b.acquiredOn)));
      setForm(initialForm);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save holding.");
    } finally {
      setSaving(false);
    }
  }

  async function removeLot(lotId: string) {
    setRemovingId(lotId);
    setNotice("");
    try {
      const response = await fetch(path, {
        method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ lotId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not remove holding.");
      setLots((current) => current.filter((lot) => lot.id !== lotId));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not remove holding.");
    } finally {
      setRemovingId(null);
    }
  }

  return <section className="lots-panel" aria-label={`Holdings in ${portfolioName}`}>
    <div className="section-head"><div><h2 className="section-title">{portfolioName} · purchase lots</h2><p className="section-sub">Entered by you. ISIN format is checked; listing and prices are not verified.</p></div></div>
    <form className="lot-form" onSubmit={addLot}>
      <label className="field-label">ISIN<input required maxLength={12} placeholder="INE002A01018" value={form.isin} onChange={(event) => setForm((current) => ({ ...current, isin: event.target.value.toUpperCase() }))} /></label>
      <label className="field-label">Issuer label<input required maxLength={120} placeholder="Company name on your statement" value={form.issuerLabel} onChange={(event) => setForm((current) => ({ ...current, issuerLabel: event.target.value }))} /></label>
      <label className="field-label">Acquired on<input required type="date" max={new Date().toISOString().slice(0, 10)} value={form.acquiredOn} onChange={(event) => setForm((current) => ({ ...current, acquiredOn: event.target.value }))} /></label>
      <label className="field-label">Shares in this lot<input required type="number" min="1" step="1" value={form.quantity} onChange={(event) => setForm((current) => ({ ...current, quantity: event.target.value }))} /></label>
      <label className="field-label">Cost per share (₹)<input required inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" placeholder="From your contract note" value={form.unitCostRupees} onChange={(event) => setForm((current) => ({ ...current, unitCostRupees: event.target.value }))} /></label>
      <button className="button-primary" type="submit" disabled={saving}><Plus size={14} />{saving ? "Saving…" : "Add lot"}</button>
    </form>
    {notice && <p className="collection-notice" role="status">{notice}</p>}
    {loading ? <p className="lot-empty">Loading holdings…</p> : lots.length === 0 ? <p className="lot-empty">No purchase lots recorded yet.</p> :
      <div className="lot-list">{lots.map((lot) => <div className="lot-row" key={lot.id}><div><strong>{lot.issuerLabel}</strong><span>{lot.isin} · Acquired {lot.acquiredOn}</span></div><div className="lot-amount"><strong>{lot.quantity.toLocaleString("en-IN")} shares</strong><span>{rupees(lot.unitCostRupees)} per share · your input</span></div><button type="button" className="icon-button" aria-label={`Remove ${lot.issuerLabel} lot acquired ${lot.acquiredOn}`} disabled={removingId === lot.id} onClick={() => void removeLot(lot.id)}><Trash2 size={15} /></button></div>)}</div>}
    <p className="field-help">These are purchase records, not current holdings or portfolio value. Sales, splits, fees, and corporate actions are not reconciled yet.</p>
  </section>;
}
