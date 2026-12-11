"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Activity, Bookmark, Calculator, Compass, MessageCircle, ShieldCheck, TrendingUp, WalletCards } from "lucide-react";
import { estimateListedEquityCapitalGains, type ListedEquityTaxEstimate } from "@/tax/listed-equity-estimator";
import { parseStoredTaxPrefill, TAX_PREFILL_SESSION_KEY } from "@/tax/portfolio-sale-prefill";
import { planListedEquityGain } from "@/tax/lawful-planning";
import { authClient } from "@/lib/auth-client";
import type { RecordedYearSummary } from "@/tax/recorded-sale-summary";
import { RecordedYearRows } from "@/components/recorded-year-rows";

const navigation = [
  { label: "Home", href: "/", icon: Compass },
  { label: "Markets", href: "/markets", icon: TrendingUp },
  { label: "Watchlist", href: "/watchlist", icon: Bookmark },
  { label: "My Portfolio", href: "/portfolio", icon: WalletCards },
  { label: "Tax", href: "/tax", icon: Calculator },
  { label: "AI Assistant", icon: MessageCircle },
];

const initialForm = {
  acquiredOn: "",
  transferredOn: "",
  acquisitionCostRupees: "",
  saleProceedsRupees: "",
  transferExpensesRupees: "0.00",
  sttPaidAtAcquisition: false,
  sttPaidAtTransfer: false,
  otherQualifyingAnnualLtcgRupees: "",
  fairMarketValueJan2018Rupees: "",
  listedOnJan2018: false,
};

function rupees(value: string) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(value));
}

export function TaxWorkspace() {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const [form, setForm] = useState(initialForm);
  const [estimate, setEstimate] = useState<ListedEquityTaxEstimate | null>(null);
  const [prefilled, setPrefilled] = useState(false);
  const [recordedYears, setRecordedYears] = useState<RecordedYearSummary[]>([]);
  const [recordsLoadedFor, setRecordsLoadedFor] = useState<string | null>(null);
  const [recordsError, setRecordsError] = useState(false);
  const planning = planListedEquityGain(estimate);

  useEffect(() => {
    if (!session?.user.id) return;
    const ownerId = session.user.id;
    let cancelled = false;
    void fetch("/api/tax/recorded-sales", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Records unavailable");
        return response.json() as Promise<{ years: RecordedYearSummary[] }>;
      })
      .then((result) => { if (!cancelled) { setRecordedYears(result.years); setRecordsError(false); } })
      .catch(() => { if (!cancelled) setRecordsError(true); })
      .finally(() => { if (!cancelled) setRecordsLoadedFor(ownerId); });
    return () => { cancelled = true; };
  }, [session?.user.id]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const saved = sessionStorage.getItem(TAX_PREFILL_SESSION_KEY);
        if (!saved) return;
        sessionStorage.removeItem(TAX_PREFILL_SESSION_KEY);
        const prefill = parseStoredTaxPrefill(JSON.parse(saved));
        if (prefill) {
          setForm((current) => ({ ...current, ...prefill }));
          setPrefilled(true);
        }
      } catch {
        // Manual entry remains available if session storage is disabled or malformed.
      }
    });
    return () => { active = false; };
  }, []);

  function update<K extends keyof typeof initialForm>(key: K, value: (typeof initialForm)[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setEstimate(null);
  }

  function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEstimate(estimateListedEquityCapitalGains(form));
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link className="brand" href="/"><div className="brand-mark"><Activity size={19} strokeWidth={2.5} /></div><div className="brand-name">money<span>feed</span></div></Link>
        <div className="nav-label">Workspace</div>
        <nav className="nav-list" aria-label="Primary navigation">
          {navigation.map(({ label, href, icon: Icon }) => href
            ? <Link key={label} href={href} className={`nav-item ${label === "Tax" ? "active" : ""}`} aria-current={label === "Tax" ? "page" : undefined}><Icon size={17} strokeWidth={1.8} /><span>{label}</span></Link>
            : <span key={label} className="nav-item nav-item-disabled" aria-disabled="true"><Icon size={17} strokeWidth={1.8} /><span>{label}</span></span>)}
        </nav>
        <div className="sidebar-bottom"><div className="sidebar-note"><div className="note-icon"><Calculator size={15} /></div><p><strong>Clear tax estimates.</strong><br />Every estimate shows its tax-year rule set and source.</p></div></div>
      </aside>

      <main className="main-area">
        <header className="topbar"><div className="crumb">Moneyfeed <span style={{ color: "#c0c8c3", padding: "0 8px" }}>/</span> <strong>Tax</strong></div><div className="top-actions"><span className="data-source-label">Rule set reviewed 10 Dec 2026 · daily source checks configured</span></div></header>
        <div className="content collection-content">
          <section className="welcome"><div><p className="eyebrow">TAX ESTIMATOR</p><h1>Understand tax on a share sale</h1><p>Estimate the special-rate income-tax component for one listed-equity sale.</p></div></section>

          <div className="data-note"><Calculator size={14} /><span>This is an estimate of income tax on a gain. It is not a broker TDS calculation. STT and broker charges are separate.</span></div>
          {prefilled && <div className="data-note tax-prefill-note"><Calculator size={14} /><span>Dates and amounts came from one recorded sale. Confirm the cost and transfer expenses, STT on your contract notes, and all other qualifying gains for this tax year before calculating.</span></div>}

          <section className="tax-records-card" aria-label="Recorded sale totals across Moneyfeed portfolios">
            <div><p className="eyebrow">YOUR RECORDED SALES</p><h2>One view across your portfolios</h2><p className="field-help">Arithmetic gains and losses from sales you entered in Moneyfeed. This excludes other brokers, unrecorded trades, STT eligibility, tax adjustments, and any final tax due.</p></div>
            {sessionPending ? <p className="field-help">Checking your account…</p> : !session ?
              <p className="field-help"><Link href="/login">Sign in</Link> to see your recorded sales.</p> : recordsLoadedFor !== session.user.id ?
              <p className="field-help">Loading recorded sales…</p> : recordsError ?
              <p className="collection-notice">Recorded sales are temporarily unavailable.</p> : recordedYears.length === 0 ?
              <p className="field-help">No sales are recorded in your Moneyfeed portfolios yet.</p> :
              <RecordedYearRows years={recordedYears} />}
          </section>

          <form className="tax-form" onSubmit={calculate}>
            <div className="tax-form-grid">
              <label className="field-label">Date acquired<input type="date" required value={form.acquiredOn} onChange={(event) => update("acquiredOn", event.target.value)} /></label>
              <label className="field-label">Date sold<input type="date" required value={form.transferredOn} onChange={(event) => update("transferredOn", event.target.value)} /></label>
              <label className="field-label">Purchase cost (₹)<input inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" required placeholder="Amount on contract note" value={form.acquisitionCostRupees} onChange={(event) => update("acquisitionCostRupees", event.target.value)} /></label>
              {form.acquiredOn && form.acquiredOn < "2018-02-01" && <label className="field-label">Qualifying 31 Jan 2018 fair market value of all shares sold (₹)<input inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" required placeholder="Total for the shares in this sale" value={form.fairMarketValueJan2018Rupees} onChange={(event) => update("fairMarketValueJan2018Rupees", event.target.value)} /><span className="field-help">Use the exchange price defined by the applicable grandfathering rule. Check the historic quote and corporate actions.</span></label>}
              <label className="field-label">Sale proceeds (₹)<input inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" required placeholder="Amount on contract note" value={form.saleProceedsRupees} onChange={(event) => update("saleProceedsRupees", event.target.value)} /></label>
              <label className="field-label">Transfer expenses (₹)<input inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" required value={form.transferExpensesRupees} onChange={(event) => update("transferExpensesRupees", event.target.value)} /></label>
              <label className="field-label">Other net qualifying LTCG this tax year (₹)<input inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" required value={form.otherQualifyingAnnualLtcgRupees} onChange={(event) => update("otherQualifyingAnnualLtcgRupees", event.target.value)} /><span className="field-help">Used to apply the annual ₹1,25,000 threshold across qualifying listed-equity gains.</span></label>
            </div>

            <fieldset className="tax-stt-group"><legend>Confirm STT from your contract notes</legend>
              <label><input type="checkbox" checked={form.sttPaidAtAcquisition} onChange={(event) => update("sttPaidAtAcquisition", event.target.checked)} /> STT was paid when these shares were acquired</label>
              <label><input type="checkbox" checked={form.sttPaidAtTransfer} onChange={(event) => update("sttPaidAtTransfer", event.target.checked)} /> STT was paid when these shares were sold</label>
            </fieldset>
            {form.acquiredOn && form.acquiredOn < "2018-02-01" && <label className="tax-confirmation"><input type="checkbox" checked={form.listedOnJan2018} onChange={(event) => update("listedOnJan2018", event.target.checked)} /> I confirmed these shares were listed on 31 January 2018, checked any corporate actions or special acquisition history, and entered the qualifying fair market value.</label>}
            <button className="button-primary" type="submit">Calculate estimate</button>
          </form>

          {estimate && <section className="tax-result" aria-live="polite">
            {estimate.status === "estimated" ? <>
              <div className="tax-result-header"><div><p className="eyebrow">ESTIMATED BASE INCOME TAX</p><h2>{rupees(estimate.estimatedBaseIncomeTaxRupees)}</h2></div><span className="collection-private">{estimate.holdingType === "long_term" ? "Long-term" : "Short-term"}</span></div>
              <p className="tax-result-meta">{estimate.taxAct} · {estimate.taxYear} · Rule set {estimate.ruleVersion} · reviewed {estimate.rulesReviewedOn}</p>
              <dl className="tax-result-values">{estimate.grandfatheringApplied && <div><dt>Cost used after grandfathering</dt><dd>{rupees(estimate.costBasisRupees)}</dd></div>}<div><dt>Estimated gain</dt><dd>{rupees(estimate.gainRupees)}</dd></div><div><dt>Taxable gain in this estimate</dt><dd>{rupees(estimate.taxableGainRupees)}</dd></div></dl>
              <ul className="tax-notices">{estimate.notices.map((notice) => <li key={notice}>{notice}</li>)}</ul>
              <div className="tax-sources"><strong>Official rule sources</strong>{estimate.ruleSources.map((source) => <a href={source} target="_blank" rel="noreferrer" key={source}>{new URL(source).pathname.split("/").filter(Boolean).at(-1)?.replaceAll("-", " ")}</a>)}</div>
            </> : <div className="tax-context"><strong>{estimate.status === "requires_context" ? "More tax context is needed" : estimate.status === "unsupported" ? "This transfer is outside the supported rule set" : "Check the entered details"}</strong><p>{estimate.reason}</p></div>}
          </section>}

          <section className="tax-planning-card"><div className="empty-icon"><ShieldCheck size={18} /></div><div className="empty-copy"><strong>Lawful tax planning</strong><p>{planning.lossRule}</p><p>{planning.reinvestmentRule}</p><ul className="tax-notices">{planning.reinvestmentChecks.map((check) => <li key={check}>{check}</li>)}</ul><div className="tax-sources">{planning.sources.map((source) => <a href={source.url} target="_blank" rel="noreferrer" key={source.url}>{source.label}</a>)}</div><p className="field-help">These are review prompts, not a relief calculation or a claim of eligibility. No concealment, sham transactions, or evasion. Rules reviewed 10 Dec 2026; estimates pause after 90 days without review. Daily source checks flag changes for human review and do not update tax rules automatically.</p></div></section>
          <p className="footer-note">This tax calculation is not saved. Portfolio purchase and sale records remain in your Moneyfeed account.</p>
        </div>
      </main>
    </div>
  );
}
