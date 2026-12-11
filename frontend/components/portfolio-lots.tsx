"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Plus, RefreshCw, SlidersHorizontal, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { prefillFromPortfolioSale, TAX_PREFILL_SESSION_KEY } from "@backend/tax/portfolio-sale-prefill";
import { PortfolioCsvImport } from "@frontend/components/portfolio-csv-import";
import { summarizeRecordedSales } from "@backend/tax/recorded-sale-summary";
import { RecordedYearRows } from "@frontend/components/recorded-year-rows";
import { summarizeRecordedCostConcentration } from "@backend/quant/recorded-cost-concentration";
import type { LiveQuote } from "@backend/market/live-provider";

type Lot = {
  id: string;
  isin: string;
  issuerLabel: string;
  acquiredOn: string;
  quantity: number;
  unitCostRupees: string;
};

type Sale = {
  id: string;
  lotId: string;
  soldOn: string;
  quantity: number;
  unitSalePriceRupees: string;
  unitCostRupees: string;
  transferExpensesRupees: string;
  acquiredOn: string;
  issuerLabel: string;
  isin: string;
  gainBeforeTaxRupees: string;
};

const initialForm = { isin: "", issuerLabel: "", acquiredOn: "", quantity: "", unitCostRupees: "" };
const initialSaleForm = { lotId: "", soldOn: "", quantity: "", unitSalePriceRupees: "", transferExpensesRupees: "0.00" };

function rupees(value: string): string {
  const negative = value.startsWith("-");
  const [whole, fraction = ""] = (negative ? value.slice(1) : value).split(".");
  return `${negative ? "-" : ""}₹${BigInt(whole).toLocaleString("en-IN")}.${fraction.padEnd(2, "0")}`;
}

function formatInrNumber(value: number): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
}

export function PortfolioLots({
  portfolioId,
  portfolioName,
  ownerUserId,
}: {
  portfolioId: string;
  portfolioName: string;
  ownerUserId: string;
}) {
  const router = useRouter();
  const [lots, setLots] = useState<Lot[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [form, setForm] = useState(initialForm);
  const [saleForm, setSaleForm] = useState(initialSaleForm);
  const [loading, setLoading] = useState(true);
  const [salesLoaded, setSalesLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingSale, setSavingSale] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [removingSaleId, setRemovingSaleId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [liveQuotes, setLiveQuotes] = useState<Record<string, LiveQuote>>({});
  const [refreshingLive, setRefreshingLive] = useState(false);
  const path = `/api/portfolios/${encodeURIComponent(portfolioId)}/lots`;
  const salesPath = `/api/portfolios/${encodeURIComponent(portfolioId)}/sales`;
  const annualSummary = summarizeRecordedSales(sales);
  const costMix = salesLoaded ? summarizeRecordedCostConcentration(lots, sales) : null;

  const loadSales = useCallback(async (): Promise<Sale[]> => {
    const response = await fetch(salesPath, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Sales unavailable.");
    return data.sales as Sale[];
  }, [salesPath]);

  function remaining(lot: Lot): number {
    return (
      lot.quantity -
      sales.filter((sale) => sale.lotId === lot.id).reduce((count, sale) => count + sale.quantity, 0)
    );
  }

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      fetch(path, { cache: "no-store" }).then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Holdings unavailable.");
        return data.lots as Lot[];
      }),
      loadSales(),
    ])
      .then(([items, recordedSales]) => {
        if (!cancelled) {
          setLots(items);
          setSales(recordedSales);
          setSalesLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) setNotice("Portfolio records are temporarily unavailable.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [path, loadSales, ownerUserId]);

  const refreshLiveValuation = useCallback(async (holdings: Array<{ isin: string }>) => {
    if (holdings.length === 0) return;
    setRefreshingLive(true);
    try {
      const symbols = holdings.map((item) => item.isin).join(",");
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
        for (const entry of body.quotes) {
          if (entry.status === "ready" && entry.quote) map[entry.query] = entry.quote;
        }
        setLiveQuotes(map);
      }
    } catch {
      // Keep recorded cost view intact if live provider is off.
    } finally {
      setRefreshingLive(false);
    }
  }, []);

  useEffect(() => {
    if (costMix?.status !== "ready" || costMix.holdings.length === 0) return;
    let active = true;
    const symbols = costMix.holdings.map((item) => item.isin).join(",");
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
        for (const entry of body.quotes) {
          if (entry.status === "ready" && entry.quote) map[entry.query] = entry.quote;
        }
        setLiveQuotes(map);
      })
      .catch(() => {
        // Keep recorded cost view intact if live provider is off.
      });
    return () => {
      active = false;
    };
  }, [costMix]);

  async function addLot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setNotice("");
    try {
      const response = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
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
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lotId }),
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

  async function addSale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingSale(true);
    setNotice("");
    let saved = false;
    try {
      const response = await fetch(salesPath, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...saleForm, quantity: Number(saleForm.quantity) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save sale.");
      saved = true;
      setSales(await loadSales());
      setSaleForm(initialSaleForm);
    } catch (error) {
      if (saved) setSalesLoaded(false);
      setNotice(
        saved
          ? "Sale saved, but the updated list could not be loaded. Refresh this page."
          : error instanceof Error
            ? error.message
            : "Could not save sale.",
      );
    } finally {
      setSavingSale(false);
    }
  }

  async function removeSale(saleId: string) {
    setRemovingSaleId(saleId);
    setNotice("");
    try {
      const response = await fetch(salesPath, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ saleId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not remove sale.");
      setSales((current) => current.filter((sale) => sale.id !== saleId));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not remove sale.");
    } finally {
      setRemovingSaleId(null);
    }
  }

  function estimateSaleTax(sale: Sale) {
    const prefill = prefillFromPortfolioSale(sale);
    if (!prefill) {
      setNotice("This sale cannot be transferred to the tax form. Check its recorded amounts.");
      return;
    }
    try {
      sessionStorage.setItem(TAX_PREFILL_SESSION_KEY, JSON.stringify(prefill));
      router.push("/tax");
    } catch {
      setNotice("The browser could not open the tax form with this sale. You can enter it manually on the Tax page.");
    }
  }

  async function reloadLots() {
    const response = await fetch(path, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Holdings unavailable.");
    setLots(data.lots as Lot[]);
  }

  const liveSummary =
    costMix?.status === "ready" && Object.keys(liveQuotes).length > 0
      ? (() => {
          let valuedCost = 0;
          let liveValue = 0;
          let coveredCount = 0;
          for (const item of costMix.holdings) {
            const quote = liveQuotes[item.isin];
            if (!quote) continue;
            coveredCount++;
            valuedCost += Number(item.recordedCostRupees);
            liveValue += item.remainingShares * quote.price;
          }
          if (coveredCount === 0) return null;
          return {
            coveredCount,
            totalCount: costMix.holdings.length,
            valuedCost,
            liveValue,
            unrealized: liveValue - valuedCost,
            provider: Object.values(liveQuotes)[0].provider,
          };
        })()
      : null;

  return (
    <section className="lots-panel" aria-label={`Holdings in ${portfolioName}`}>
      <div className="section-head">
        <div>
          <h2 className="section-title">{portfolioName} · purchase lots</h2>
          <p className="section-sub">Entered by you. ISIN format is checked; listing and prices are verified only when a market feed is connected.</p>
        </div>
        <Link className="button-secondary" href={`/optimizer?portfolioId=${encodeURIComponent(portfolioId)}`}>
          <SlidersHorizontal size={14} />
          Optimize &amp; Risk Check
        </Link>
      </div>
      <form className="lot-form" onSubmit={addLot}>
        <label className="field-label">
          ISIN
          <input
            required
            maxLength={12}
            placeholder="INE002A01018"
            value={form.isin}
            onChange={(event) => setForm((current) => ({ ...current, isin: event.target.value.toUpperCase() }))}
          />
        </label>
        <label className="field-label">
          Issuer label
          <input
            required
            maxLength={120}
            placeholder="Company name on your statement"
            value={form.issuerLabel}
            onChange={(event) => setForm((current) => ({ ...current, issuerLabel: event.target.value }))}
          />
        </label>
        <label className="field-label">
          Acquired on
          <input
            required
            type="date"
            max={new Date().toISOString().slice(0, 10)}
            value={form.acquiredOn}
            onChange={(event) => setForm((current) => ({ ...current, acquiredOn: event.target.value }))}
          />
        </label>
        <label className="field-label">
          Shares in this lot
          <input
            required
            type="number"
            min="1"
            step="1"
            value={form.quantity}
            onChange={(event) => setForm((current) => ({ ...current, quantity: event.target.value }))}
          />
        </label>
        <label className="field-label">
          Cost per share (₹)
          <input
            required
            inputMode="decimal"
            pattern="[0-9]+(\.[0-9]{1,2})?"
            placeholder="From your contract note"
            value={form.unitCostRupees}
            onChange={(event) => setForm((current) => ({ ...current, unitCostRupees: event.target.value }))}
          />
        </label>
        <button className="button-primary" type="submit" disabled={saving}>
          <Plus size={14} />
          {saving ? "Saving…" : "Add lot"}
        </button>
      </form>
      <PortfolioCsvImport path={path} onImported={reloadLots} />
      {notice && (
        <p className="collection-notice" role="status">
          {notice}
        </p>
      )}
      {loading ? (
        <p className="lot-empty">Loading holdings…</p>
      ) : lots.length === 0 ? (
        <p className="lot-empty">No purchase lots recorded yet.</p>
      ) : (
        <div className="lot-list">
          {lots.map((lot) => (
            <div className="lot-row" key={lot.id}>
              <div>
                <strong>{lot.issuerLabel}</strong>
                <span>
                  {lot.isin} · Acquired {lot.acquiredOn}
                  {liveQuotes[lot.isin] ? ` · Live ${formatInrNumber(liveQuotes[lot.isin].price)}` : ""}
                </span>
              </div>
              <div className="lot-amount">
                <strong>
                  {salesLoaded
                    ? `${remaining(lot).toLocaleString("en-IN")} recorded unsold`
                    : `${lot.quantity.toLocaleString("en-IN")} purchased`}{" "}
                  shares
                </strong>
                <span>{rupees(lot.unitCostRupees)} per share · your input</span>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove ${lot.issuerLabel} lot acquired ${lot.acquiredOn}`}
                disabled={removingId === lot.id}
                onClick={() => void removeLot(lot.id)}
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </div>
      )}

      {liveSummary && (
        <section className="cost-mix" aria-label="Live market valuation">
          <div className="section-head">
            <div>
              <h2 className="section-title">Live market valuation ({liveSummary.provider})</h2>
              <p className="section-sub">
                Covering {liveSummary.coveredCount} of {liveSummary.totalCount} unsold ISINs · separate from recorded purchase cost
              </p>
            </div>
            <button
              type="button"
              className="button-secondary"
              disabled={refreshingLive}
              onClick={() => costMix?.status === "ready" && void refreshLiveValuation(costMix.holdings)}
            >
              <RefreshCw size={13} className={refreshingLive ? "spin-icon" : ""} />
              Refresh
            </button>
          </div>
          <dl className="tax-result-values" style={{ margin: "10px 0 0" }}>
            <div>
              <dt>Live Market Value</dt>
              <dd>{formatInrNumber(liveSummary.liveValue)}</dd>
            </div>
            <div>
              <dt>Cost Basis (Covered)</dt>
              <dd>{formatInrNumber(liveSummary.valuedCost)}</dd>
            </div>
            <div>
              <dt>Unrealized Gain / Loss</dt>
              <dd style={{ color: liveSummary.unrealized >= 0 ? "var(--green)" : "#b84032" }}>
                {liveSummary.unrealized >= 0 ? "+" : ""}
                {formatInrNumber(liveSummary.unrealized)}
              </dd>
            </div>
          </dl>
        </section>
      )}

      {costMix?.status === "unavailable" && <p className="collection-notice">{costMix.reason}</p>}
      {costMix?.status === "ready" && (
        <section className="cost-mix" aria-label="Recorded purchase-cost concentration">
          <div className="section-head">
            <div>
              <h2 className="section-title">Recorded cost mix</h2>
              <p className="section-sub">
                Remaining shares at your entered purchase costs · {costMix.holdingCount} ISIN
                {costMix.holdingCount === 1 ? "" : "s"}
              </p>
            </div>
          </div>
          <div className="cost-mix-summary">
            <strong>{rupees(costMix.totalRecordedCostRupees)}</strong>
            <span>Recorded cost of unsold shares</span>
          </div>
          <div className="cost-mix-list">
            {costMix.holdings.slice(0, 5).map((item) => (
              <div className="cost-mix-row" key={item.isin}>
                <div className="cost-mix-heading">
                  <span>
                    <strong>{item.issuerLabel}</strong>
                    <small>
                      {item.isin} · {item.remainingShares.toLocaleString("en-IN")} recorded unsold shares
                    </small>
                  </span>
                  <strong>{(item.shareBasisPoints / 100).toFixed(1)}%</strong>
                </div>
                <div className="cost-mix-track">
                  <div style={{ width: `${item.shareBasisPoints / 100}%` }} />
                </div>
              </div>
            ))}
          </div>
          {costMix.holdings.length > 5 && <p className="field-help">Showing the five largest recorded cost positions.</p>}
          <p className="field-help">
            These are purchase-cost shares from your entries, not current market weights, diversification advice, or a volatility-based risk score. Prices, corporate actions, other accounts, and cash are not included.
          </p>
        </section>
      )}
      {salesLoaded && lots.some((lot) => remaining(lot) > 0) && (
        <>
          <div className="section-head">
            <div>
              <h2 className="section-title">Record a sale</h2>
              <p className="section-sub">Choose the purchase lot used for this sale.</p>
            </div>
          </div>
          <form className="lot-form" onSubmit={addSale}>
            <label className="field-label">
              Purchase lot
              <select
                required
                value={saleForm.lotId}
                onChange={(event) => setSaleForm((current) => ({ ...current, lotId: event.target.value }))}
              >
                <option value="">Select a lot</option>
                {lots
                  .filter((lot) => remaining(lot) > 0)
                  .map((lot) => (
                    <option key={lot.id} value={lot.id}>
                      {lot.issuerLabel} · {lot.acquiredOn} · {remaining(lot)} unsold
                    </option>
                  ))}
              </select>
            </label>
            <label className="field-label">
              Sold on
              <input
                required
                type="date"
                max={new Date().toISOString().slice(0, 10)}
                value={saleForm.soldOn}
                onChange={(event) => setSaleForm((current) => ({ ...current, soldOn: event.target.value }))}
              />
            </label>
            <label className="field-label">
              Shares sold
              <input
                required
                type="number"
                min="1"
                step="1"
                max={lots.find((lot) => lot.id === saleForm.lotId) ? remaining(lots.find((lot) => lot.id === saleForm.lotId)!) : undefined}
                value={saleForm.quantity}
                onChange={(event) => setSaleForm((current) => ({ ...current, quantity: event.target.value }))}
              />
            </label>
            <label className="field-label">
              Sale price per share (₹)
              <input
                required
                inputMode="decimal"
                pattern="[0-9]+(\.[0-9]{1,2})?"
                value={saleForm.unitSalePriceRupees}
                onChange={(event) => setSaleForm((current) => ({ ...current, unitSalePriceRupees: event.target.value }))}
              />
            </label>
            <label className="field-label">
              Total transfer expenses (₹)
              <input
                required
                inputMode="decimal"
                pattern="[0-9]+(\.[0-9]{1,2})?"
                value={saleForm.transferExpensesRupees}
                onChange={(event) => setSaleForm((current) => ({ ...current, transferExpensesRupees: event.target.value }))}
              />
            </label>
            <button className="button-primary" type="submit" disabled={savingSale}>
              <Plus size={14} />
              {savingSale ? "Saving…" : "Record sale"}
            </button>
          </form>
        </>
      )}
      {salesLoaded && sales.length > 0 && (
        <>
          <div className="section-head">
            <div>
              <h2 className="section-title">Recorded gains and losses by year</h2>
              <p className="section-sub">Only sales in this portfolio. Amounts are before tax and use your entered costs and proceeds.</p>
            </div>
          </div>
          {annualSummary.status === "unavailable" ? (
            <p className="collection-notice">Annual summary unavailable. Check the recorded sale amounts.</p>
          ) : (
            <RecordedYearRows years={annualSummary.years} />
          )}
          <p className="field-help">
            This is not your total yearly gain, allowable loss set-off, or tax payable. Other portfolios, brokers, STT eligibility, corporate actions, and return history are not included.{" "}
            <a href="https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/objective-and-scope-new-act" target="_blank" rel="noreferrer">
              Income Tax Department: tax-year dates
            </a>
            .
          </p>
          <div className="section-head">
            <div>
              <h2 className="section-title">Recorded sales</h2>
              <p className="section-sub">Gain or loss before tax, based only on your entered cost, sale price, and transfer expenses.</p>
            </div>
          </div>
          <div className="lot-list">
            {sales.map((sale) => (
              <div className="lot-row" key={sale.id}>
                <div>
                  <strong>{sale.issuerLabel}</strong>
                  <span>
                    {sale.isin} · Sold {sale.soldOn} · {sale.quantity.toLocaleString("en-IN")} shares
                  </span>
                </div>
                <div className="lot-amount">
                  <strong>{rupees(sale.gainBeforeTaxRupees)} gain/loss</strong>
                  <span>
                    {rupees(sale.unitSalePriceRupees)} per share · {rupees(sale.transferExpensesRupees)} expenses
                  </span>
                </div>
                <button type="button" className="button-secondary" onClick={() => estimateSaleTax(sale)}>
                  Estimate tax
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove sale of ${sale.issuerLabel} on ${sale.soldOn}`}
                  disabled={removingSaleId === sale.id}
                  onClick={() => void removeSale(sale.id)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      <p className="field-help">
        This ledger uses your inputs. It does not verify NSE listing, contract notes, acquisition fees, splits, bonuses, or other corporate actions. Recorded unsold shares are not a broker balance or market value; realized gain/loss is not a final tax calculation.
      </p>
    </section>
  );
}
