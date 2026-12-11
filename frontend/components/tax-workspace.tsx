"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, Calculator, CheckCircle2, FileText, PiggyBank, RefreshCw, ShieldCheck, Sparkles } from "lucide-react";
import { estimateListedEquityCapitalGains, type ListedEquityTaxEstimate } from "@backend/tax/listed-equity-estimator";
import { parseStoredTaxPrefill, TAX_PREFILL_SESSION_KEY } from "@backend/tax/portfolio-sale-prefill";
import { planListedEquityGain } from "@backend/tax/lawful-planning";
import {
  computeFullTaxBreakdown,
  simulateLawfulTaxStrategies,
  type IncomeBracket,
} from "@backend/tax/tax-planner";
import type { TaxSourceSyncReport } from "@backend/tax/rule-registry";
import { authClient } from "@frontend/lib/auth-client";
import type { RecordedYearSummary } from "@backend/tax/recorded-sale-summary";
import { RecordedYearRows } from "@frontend/components/recorded-year-rows";
import { AppSidebar } from "@frontend/components/app-sidebar";
import { InfoTip } from "@frontend/components/info-tip";

type TaxTab = "calculator" | "save" | "rules";

function stripCommas(raw: string): string {
  return raw.replace(/,/g, "").trim();
}

function formatIndianInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return "";
  const dotIdx = cleaned.indexOf(".");
  const intPartRaw = dotIdx >= 0 ? cleaned.slice(0, dotIdx) : cleaned;
  const fracRaw = dotIdx >= 0 ? cleaned.slice(dotIdx + 1).replace(/\./g, "").slice(0, 2) : "";
  const intDigits = intPartRaw.replace(/^0+(?=\d)/, "");
  const formattedInt = intDigits
    ? new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Number(intDigits))
    : dotIdx >= 0
      ? "0"
      : "";
  if (dotIdx >= 0) {
    return `${formattedInt}.${fracRaw}`;
  }
  return formattedInt;
}

const initialForm = {
  acquiredOn: "2024-06-01",
  transferredOn: "2026-12-01",
  acquisitionCostRupees: "5,00,000",
  saleProceedsRupees: "12,00,000",
  transferExpensesRupees: "0",
  sttPaidAtAcquisition: true,
  sttPaidAtTransfer: true,
  otherQualifyingAnnualLtcgRupees: "0",
  fairMarketValueJan2018Rupees: "",
  listedOnJan2018: false,
};

function toEstimatorInput(form: typeof initialForm) {
  return {
    ...form,
    acquisitionCostRupees: stripCommas(form.acquisitionCostRupees) || "0",
    saleProceedsRupees: stripCommas(form.saleProceedsRupees) || "0",
    transferExpensesRupees: stripCommas(form.transferExpensesRupees) || "0",
    otherQualifyingAnnualLtcgRupees: stripCommas(form.otherQualifyingAnnualLtcgRupees) || "0",
    fairMarketValueJan2018Rupees: form.fairMarketValueJan2018Rupees
      ? stripCommas(form.fairMarketValueJan2018Rupees)
      : "",
  };
}

function rupees(value: string | number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Math.round(Number(value) || 0));
}

function rupeesExact(value: string | number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
}

function amountHint(raw: string): string {
  const num = Number(stripCommas(raw));
  if (!Number.isFinite(num) || num <= 0) return "";
  if (num >= 1_00_00_000) {
    return `₹${formatIndianInput(String(num))} (${(num / 1_00_00_000).toFixed(2)} Crore)`;
  }
  if (num >= 1_00_000) {
    return `₹${formatIndianInput(String(num))} (${(num / 1_00_000).toFixed(2)} Lakh)`;
  }
  return rupees(num);
}

export function TaxWorkspace() {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const [activeTab, setActiveTab] = useState<TaxTab>("calculator");

  const [form, setForm] = useState(initialForm);
  const [incomeBracket, setIncomeBracket] = useState<IncomeBracket>("under_50l");
  const [estimate, setEstimate] = useState<ListedEquityTaxEstimate | null>(() =>
    estimateListedEquityCapitalGains(toEstimatorInput(initialForm)),
  );
  const [prefilled, setPrefilled] = useState(false);

  const [recordedYears, setRecordedYears] = useState<RecordedYearSummary[]>([]);
  const [recordsLoadedFor, setRecordsLoadedFor] = useState<string | null>(null);
  const [recordsError, setRecordsError] = useState(false);

  const [ruleReport, setRuleReport] = useState<TaxSourceSyncReport | null>(null);
  const [syncingRules, setSyncingRules] = useState(false);

  // Legal Tax-Saving Simulator (default: ₹1 Crore profit with house reinvestment example)
  const [simGain, setSimGain] = useState("1,00,00,000");
  const [simProceeds, setSimProceeds] = useState("1,50,00,000");
  const [simHolding, setSimHolding] = useState<"long_term" | "short_term">("long_term");
  const [simBracket, setSimBracket] = useState<IncomeBracket>("above_1cr");
  const [simLoss, setSimLoss] = useState("0");
  const [simReinvest, setSimReinvest] = useState("1,50,00,000");

  const planning = planListedEquityGain(estimate);

  useEffect(() => {
    let active = true;
    void fetch("/api/tax/rules", { cache: "no-store" })
      .then(async (res) => (res.ok ? ((await res.json()) as TaxSourceSyncReport) : null))
      .then((report) => {
        if (active && report) setRuleReport(report);
      })
      .catch(() => {
        // Static verified baseline stays active.
      });
    return () => {
      active = false;
    };
  }, []);

  async function refreshRulesFromGov() {
    setSyncingRules(true);
    try {
      const response = await fetch("/api/tax/rules", { method: "POST", cache: "no-store" });
      if (response.ok) {
        setRuleReport((await response.json()) as TaxSourceSyncReport);
      }
    } finally {
      setSyncingRules(false);
    }
  }

  useEffect(() => {
    if (!session?.user.id) return;
    const ownerId = session.user.id;
    let cancelled = false;
    void fetch("/api/tax/recorded-sales", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Records unavailable");
        return response.json() as Promise<{ years: RecordedYearSummary[] }>;
      })
      .then((result) => {
        if (!cancelled) {
          setRecordedYears(result.years);
          setRecordsError(false);
        }
      })
      .catch(() => {
        if (!cancelled) setRecordsError(true);
      })
      .finally(() => {
        if (!cancelled) setRecordsLoadedFor(ownerId);
      });
    return () => {
      cancelled = true;
    };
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
          const nextForm = {
            ...initialForm,
            ...prefill,
            acquisitionCostRupees: formatIndianInput(prefill.acquisitionCostRupees),
            saleProceedsRupees: formatIndianInput(prefill.saleProceedsRupees),
            transferExpensesRupees: formatIndianInput(prefill.transferExpensesRupees),
            sttPaidAtAcquisition: true,
            sttPaidAtTransfer: true,
          };
          setForm(nextForm);
          setEstimate(estimateListedEquityCapitalGains(toEstimatorInput(nextForm)));
          setPrefilled(true);
          setActiveTab("calculator");
        }
      } catch {
        // Manual entry remains available.
      }
    });
    return () => {
      active = false;
    };
  }, []);

  function update<K extends keyof typeof initialForm>(key: K, value: (typeof initialForm)[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setEstimate(null);
  }

  function applyCalculatorPreset(preset: {
    acquiredOn: string;
    transferredOn: string;
    acquisitionCostRupees: string;
    saleProceedsRupees: string;
    bracket?: IncomeBracket;
  }) {
    const nextForm = {
      ...initialForm,
      acquiredOn: preset.acquiredOn,
      transferredOn: preset.transferredOn,
      acquisitionCostRupees: formatIndianInput(preset.acquisitionCostRupees),
      saleProceedsRupees: formatIndianInput(preset.saleProceedsRupees),
    };
    const nextBracket = preset.bracket ?? "under_50l";
    setForm(nextForm);
    setIncomeBracket(nextBracket);
    setPrefilled(false);
    setEstimate(estimateListedEquityCapitalGains(toEstimatorInput(nextForm)));
  }

  function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEstimate(estimateListedEquityCapitalGains(toEstimatorInput(form)));
  }

  function sendToSaver() {
    if (estimate?.status === "estimated" && Number(estimate.gainRupees) > 0) {
      const gainNum = Math.round(Number(estimate.gainRupees));
      const proceedsNum = Math.max(
        gainNum,
        Math.round(Number(stripCommas(form.saleProceedsRupees)) - Number(stripCommas(form.transferExpensesRupees) || 0)),
      );
      setSimGain(formatIndianInput(String(gainNum)));
      setSimProceeds(formatIndianInput(String(proceedsNum)));
      setSimHolding(estimate.holdingType);
      setSimBracket(incomeBracket);
      setSimLoss("0");
      setSimReinvest(estimate.holdingType === "long_term" ? formatIndianInput(String(proceedsNum)) : "0");
    }
    setActiveTab("save");
  }

  const fullBreakdown =
    estimate?.status === "estimated"
      ? computeFullTaxBreakdown(
          estimate,
          stripCommas(form.saleProceedsRupees) || "0",
          stripCommas(form.transferExpensesRupees) || "0",
          incomeBracket,
        )
      : null;

  const simGainNum = Number(stripCommas(simGain)) || 0;
  const simProceedsNum = Number(stripCommas(simProceeds)) || simGainNum;

  const simResult = simulateLawfulTaxStrategies({
    gainRupees: simGainNum,
    netConsiderationRupees: simProceedsNum,
    holdingType: simHolding,
    incomeBracket: simBracket,
    availableStclRupees: Number(stripCommas(simLoss)) || 0,
    availableLtclRupees: 0,
    houseReinvestmentRupees: Number(stripCommas(simReinvest)) || 0,
    annualLtcgExemptionUsedElsewhereRupees: 0,
    taxAct: estimate?.status === "estimated" ? estimate.taxAct : "Income-tax Act, 2025",
  });

  return (
    <div className="app-shell">
      <AppSidebar note="Easy Indian share-market tax calculator & legal tax-saving guide." />

      <main className="main-area">
        <header className="topbar">
          <div className="crumb">
            MoneyFeed <span style={{ color: "#c0c8c3", padding: "0 8px" }}>/</span> <strong>Simple Tax Helper</strong>
          </div>
          <div className="top-actions">
            <span className="data-source-label">
              {ruleReport?.monitorStatus === "verified_match" ? (
                <>
                  <CheckCircle2 size={14} style={{ color: "var(--green)" }} />
                  Rules match gov.in ({ruleReport.sourcesChecked} official pages)
                </>
              ) : (
                `Rules updated ${ruleReport?.catalog.rulesReviewedOn ?? "2026-12-10"}`
              )}
            </span>
          </div>
        </header>

        <div className="content collection-content">
          <section className="welcome">
            <div>
              <p className="eyebrow">EASY SHARE TAX GUIDE</p>
              <h1>How Much Tax &amp; How to Save It Legally</h1>
              <p>
                No complicated tax words. Enter what you paid and sold for — we show your exact tax and every legal way to save it.
              </p>
            </div>
          </section>

          {/* 3-second plain-English summary strip */}
          <section className="simple-tax-strip" aria-label="Quick tax rule summary">
            <div className="simple-tax-pills">
              <div className="simple-rate-pill">
                <span>Sold within 1 year:</span>
                <strong>20% tax</strong>
              </div>
              <div className="simple-rate-pill">
                <span>Kept over 1 year:</span>
                <strong>12.5% tax</strong>
                <span>(first ₹1.25 Lakh profit/year FREE)</span>
              </div>
            </div>
            <button
              type="button"
              className="button-secondary"
              disabled={syncingRules}
              onClick={() => void refreshRulesFromGov()}
            >
              <RefreshCw size={13} className={syncingRules ? "spin-icon" : ""} />
              {syncingRules ? "Checking gov.in…" : "Check latest gov rules"}
            </button>
          </section>

          {/* Clean 3-tab navigation */}
          <div className="simple-tax-tabs" role="tablist" aria-label="Tax workspace sections">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "calculator"}
              className={`simple-tax-tab ${activeTab === "calculator" ? "active" : ""}`}
              onClick={() => setActiveTab("calculator")}
            >
              <Calculator size={16} />
              1. Check My Tax
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "save"}
              className={`simple-tax-tab ${activeTab === "save" ? "active" : ""}`}
              onClick={() => setActiveTab("save")}
            >
              <PiggyBank size={16} />
              2. Save Tax Legally
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "rules"}
              className={`simple-tax-tab ${activeTab === "rules" ? "active" : ""}`}
              onClick={() => setActiveTab("rules")}
            >
              <FileText size={16} />
              3. Rules &amp; My Sales
            </button>
          </div>

          {activeTab === "calculator" && (
            <section className="simple-tax-card" aria-label="Simple share tax calculator">
              <div className="simple-tax-head">
                <div>
                  <h2>Check how much tax you owe on a stock sale</h2>
                  <p>Pick a quick example or enter your own buy and sell amounts below.</p>
                </div>
              </div>

              {prefilled && (
                <div className="data-note" style={{ marginBottom: 18 }}>
                  <Calculator size={15} />
                  <span>Loaded numbers from your portfolio sale! Check them below to see your tax.</span>
                </div>
              )}

              <div className="simple-preset-row">
                <button
                  type="button"
                  className="simple-preset-btn"
                  onClick={() =>
                    applyCalculatorPreset({
                      acquiredOn: "2024-06-01",
                      transferredOn: "2026-12-01",
                      acquisitionCostRupees: "500000",
                      saleProceedsRupees: "1200000",
                      bracket: "under_50l",
                    })
                  }
                >
                  Example: ₹5L → ₹12L (Held &gt; 1 yr)
                </button>
                <button
                  type="button"
                  className="simple-preset-btn"
                  onClick={() =>
                    applyCalculatorPreset({
                      acquiredOn: "2024-05-01",
                      transferredOn: "2026-12-01",
                      acquisitionCostRupees: "5000000",
                      saleProceedsRupees: "15000000",
                      bracket: "above_1cr",
                    })
                  }
                >
                  Example: ₹1 Crore Profit (Held &gt; 1 yr)
                </button>
                <button
                  type="button"
                  className="simple-preset-btn"
                  onClick={() =>
                    applyCalculatorPreset({
                      acquiredOn: "2026-06-01",
                      transferredOn: "2026-12-01",
                      acquisitionCostRupees: "200000",
                      saleProceedsRupees: "300000",
                      bracket: "under_50l",
                    })
                  }
                >
                  Example: Quick Trade (&lt; 1 yr)
                </button>
              </div>

              <form onSubmit={calculate}>
                <div className="simple-field-grid">
                  <label className="simple-field">
                    When did you buy the shares?
                    <input
                      type="date"
                      required
                      value={form.acquiredOn}
                      onChange={(event) => update("acquiredOn", event.target.value)}
                    />
                  </label>
                  <label className="simple-field">
                    When did you sell the shares?
                    <input
                      type="date"
                      required
                      value={form.transferredOn}
                      onChange={(event) => update("transferredOn", event.target.value)}
                    />
                  </label>
                  <label className="simple-field">
                    Total amount you paid to buy (₹)
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      placeholder="e.g. 5,00,000"
                      value={form.acquisitionCostRupees}
                      onChange={(event) => update("acquisitionCostRupees", formatIndianInput(event.target.value))}
                    />
                    {amountHint(form.acquisitionCostRupees) && (
                      <span className="simple-field-hint">{amountHint(form.acquisitionCostRupees)}</span>
                    )}
                  </label>
                  <label className="simple-field">
                    Total amount you got when selling (₹)
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      placeholder="e.g. 12,00,000"
                      value={form.saleProceedsRupees}
                      onChange={(event) => update("saleProceedsRupees", formatIndianInput(event.target.value))}
                    />
                    {amountHint(form.saleProceedsRupees) && (
                      <span className="simple-field-hint">{amountHint(form.saleProceedsRupees)}</span>
                    )}
                  </label>
                  <label className="simple-field" style={{ gridColumn: "1 / -1" }}>
                    <span className="field-label-inline">
                      Your total income in this year (salary + business + profit)
                      <InfoTip
                        label="Why income slab matters"
                        text="If your total yearly income is over ₹50 Lakh, the govt adds a surcharge (+10% or +15% max on stock gains) on top of base tax."
                      />
                    </span>
                    <select
                      value={incomeBracket}
                      onChange={(e) => setIncomeBracket(e.target.value as IncomeBracket)}
                    >
                      <option value="under_50l">Up to ₹50 Lakh (Normal tax, no extra surcharge)</option>
                      <option value="50l_to_1cr">₹50 Lakh to ₹1 Crore (+10% surcharge on tax)</option>
                      <option value="above_1cr">Above ₹1 Crore (+15% max surcharge on tax)</option>
                    </select>
                  </label>
                  {form.acquiredOn && form.acquiredOn < "2018-02-01" && (
                    <label className="simple-field" style={{ gridColumn: "1 / -1" }}>
                      <span className="field-label-inline">
                        Value of those shares on 31 Jan 2018 (₹)
                        <InfoTip
                          label="What is 31 Jan 2018 grandfathering?"
                          text="Gains made before 31 Jan 2018 are protected from LTCG tax. Entering the 31 Jan 2018 share price prevents paying tax on pre-2018 profits."
                        />
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        required
                        placeholder="Enter 31 Jan 2018 total value (e.g. 8,00,000)"
                        value={form.fairMarketValueJan2018Rupees}
                        onChange={(event) => update("fairMarketValueJan2018Rupees", formatIndianInput(event.target.value))}
                      />
                    </label>
                  )}
                </div>

                <details className="simple-optional">
                  <summary>More options (brokerage fee, ₹1.25L already used, off-market shares)</summary>
                  <div className="simple-field-grid" style={{ marginTop: 14 }}>
                    <label className="simple-field">
                      Brokerage &amp; selling charges (₹)
                      <input
                        type="text"
                        inputMode="decimal"
                        required
                        value={form.transferExpensesRupees}
                        onChange={(event) => update("transferExpensesRupees", formatIndianInput(event.target.value))}
                      />
                    </label>
                    <label className="simple-field">
                      <span className="field-label-inline">
                        Part of ₹1.25L free limit already used (₹)
                        <InfoTip
                          label="What is the ₹1.25L yearly free limit?"
                          text="Every financial year (Apr–Mar), your first ₹1,25,000 of long-term profit across all equity funds & stocks is 100% tax-free. Enter only what you already used on other sales."
                        />
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={form.otherQualifyingAnnualLtcgRupees}
                        onChange={(event) => update("otherQualifyingAnnualLtcgRupees", formatIndianInput(event.target.value))}
                      />
                    </label>
                  </div>
                  <div style={{ display: "grid", gap: 8, marginTop: 14, fontSize: 13 }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <input
                        type="checkbox"
                        checked={form.sttPaidAtAcquisition && form.sttPaidAtTransfer}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setForm((c) => ({ ...c, sttPaidAtAcquisition: checked, sttPaidAtTransfer: checked }));
                          setEstimate(null);
                        }}
                      />
                      Bought &amp; sold normally on NSE/BSE (Zerodha, Groww, Upstox, etc. — STT paid automatically)
                    </label>
                    {form.acquiredOn && form.acquiredOn < "2018-02-01" && (
                      <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <input
                          type="checkbox"
                          checked={form.listedOnJan2018}
                          onChange={(event) => update("listedOnJan2018", event.target.checked)}
                        />
                        Confirm shares were listed on NSE/BSE on 31 Jan 2018
                      </label>
                    )}
                  </div>
                </details>

                <div className="simple-submit-row">
                  <button className="simple-primary-btn" type="submit">
                    <Calculator size={16} />
                    Calculate My Tax
                  </button>
                </div>
              </form>

              {estimate && (
                <div className="simple-answer-box" aria-live="polite">
                  {estimate.status !== "estimated" ? (
                    <div>
                      <strong style={{ fontSize: 16 }}>Need one quick check</strong>
                      <p style={{ margin: "6px 0 0", fontSize: 14, color: "var(--muted)" }}>{estimate.reason}</p>
                    </div>
                  ) : fullBreakdown ? (
                    <>
                      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                        <strong style={{ fontSize: 16 }}>
                          {estimate.holdingType === "long_term"
                            ? "Long-Term Gain (Kept > 1 Year · 12.5% rate)"
                            : "Short-Term Gain (Sold ≤ 1 Year · 20% rate)"}
                        </strong>
                        <span className="simple-tip-badge neutral">
                          Effective tax: {fullBreakdown.effectiveTaxRatePercent.toFixed(1)}% of profit
                        </span>
                      </div>

                      <div className="simple-answer-grid">
                        <div className="simple-answer-tile">
                          <span>Your Total Profit</span>
                          <strong>{rupeesExact(estimate.gainRupees)}</strong>
                          <small>
                            {estimate.holdingType === "long_term"
                              ? `₹1,25,000 free limit applied → Taxable profit ${rupeesExact(estimate.taxableGainRupees)}`
                              : "Short-term profit has no ₹1.25L free limit"}
                          </small>
                        </div>

                        <div className="simple-answer-tile">
                          <span className="field-label-inline">
                            Total Tax You Pay Govt
                            <InfoTip
                              label="How total tax is calculated"
                              text="Includes base capital-gains tax (12.5% LTCG above ₹1.25L or 20% STCG), any income surcharge (capped at 15%), plus mandatory 4% Health & Education Cess."
                            />
                          </span>
                          <strong>{rupeesExact(fullBreakdown.totalEstimatedTaxRupees)}</strong>
                          <small>
                            Base tax {rupees(fullBreakdown.baseIncomeTaxRupees)} + Surcharge {rupees(fullBreakdown.surchargeRupees)} + 4% Cess {rupees(fullBreakdown.cessRupees)}
                          </small>
                        </div>

                        <div className="simple-answer-tile highlight">
                          <span>Money You Keep Safely</span>
                          <strong>{rupeesExact(fullBreakdown.netPostTaxProceedsRupees)}</strong>
                          <small>Total sell money minus brokerage and total tax</small>
                        </div>
                      </div>

                      {Number(estimate.gainRupees) > 0 && (
                        <div style={{ marginTop: 18 }}>
                          <button type="button" className="button-secondary" onClick={sendToSaver} style={{ fontSize: 13, minHeight: 40, padding: "0 16px" }}>
                            See how to save tax on this profit legally
                            <ArrowRight size={15} />
                          </button>
                        </div>
                      )}
                    </>
                  ) : null}
                </div>
              )}
            </section>
          )}

          {activeTab === "save" && (
            <section className="simple-tax-card" aria-label="Legal tax saving planner">
              <div className="simple-tax-head">
                <div>
                  <h2>Made ₹1 Crore (or any profit)? Legal ways to save tax</h2>
                  <p>
                    All options below are 100% legal under Indian Income Tax laws. Never hide income — use legal exemptions instead.
                  </p>
                </div>
              </div>

              <div className="simple-preset-row">
                <button
                  type="button"
                  className="simple-preset-btn"
                  onClick={() => {
                    setSimGain("1,00,00,000");
                    setSimProceeds("1,50,00,000");
                    setSimHolding("long_term");
                    setSimBracket("above_1cr");
                    setSimLoss("0");
                    setSimReinvest("1,50,00,000");
                  }}
                >
                  <Sparkles size={13} />
                  ₹1 Cr Long-Term Profit + Buy a House
                </button>
                <button
                  type="button"
                  className="simple-preset-btn"
                  onClick={() => {
                    setSimGain("1,00,00,000");
                    setSimProceeds("1,50,00,000");
                    setSimHolding("short_term");
                    setSimBracket("above_1cr");
                    setSimLoss("15,00,000");
                    setSimReinvest("0");
                  }}
                >
                  ₹1 Cr Sold Within 1 Year
                </button>
                <button
                  type="button"
                  className="simple-preset-btn"
                  onClick={() => {
                    setSimGain("10,00,000");
                    setSimProceeds("20,00,000");
                    setSimHolding("long_term");
                    setSimBracket("under_50l");
                    setSimLoss("0");
                    setSimReinvest("0");
                  }}
                >
                  ₹10 Lakh Profit
                </button>
              </div>

              <div className="simple-compare-grid">
                <article className="simple-compare-card">
                  <span>Normal Tax (Without Any Saving)</span>
                  <h3>{rupees(simResult.baselineTax.totalTaxRupees)}</h3>
                  <p>Tax before using exemptions, loss offset, or house reinvestment.</p>
                </article>
                <article className="simple-compare-card saved">
                  <span>After Legal Saving Plan</span>
                  <h3>{rupees(simResult.postPlanningTax.totalTaxRupees)}</h3>
                  <p>
                    <strong>You legally save {rupees(simResult.postPlanningTax.totalTaxSavedRupees)}!</strong>
                  </p>
                </article>
              </div>

              <div className="simple-field-grid">
                <label className="simple-field">
                  Your Stock Profit (₹)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={simGain}
                    onChange={(e) => setSimGain(formatIndianInput(e.target.value))}
                  />
                  {amountHint(simGain) && <span className="simple-field-hint">{amountHint(simGain)}</span>}
                </label>
                <label className="simple-field">
                  Total Sale Money You Received (₹)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={simProceeds}
                    onChange={(e) => setSimProceeds(formatIndianInput(e.target.value))}
                  />
                  {amountHint(simProceeds) && <span className="simple-field-hint">{amountHint(simProceeds)}</span>}
                </label>
                <label className="simple-field">
                  How long did you keep the shares?
                  <select
                    value={simHolding}
                    onChange={(e) => setSimHolding(e.target.value as "long_term" | "short_term")}
                  >
                    <option value="long_term">More than 1 year (12.5% tax)</option>
                    <option value="short_term">1 year or less (20% tax)</option>
                  </select>
                </label>
                <label className="simple-field">
                  <span className="field-label-inline">
                    Your yearly income
                    <InfoTip
                      label="Why yearly income matters"
                      text="Surcharge applies only when total yearly taxable income exceeds ₹50 Lakh (10%) or ₹1 Crore (15% max cap on equity capital gains)."
                    />
                  </span>
                  <select
                    value={simBracket}
                    onChange={(e) => setSimBracket(e.target.value as IncomeBracket)}
                  >
                    <option value="under_50l">Up to ₹50 Lakh (no extra surcharge)</option>
                    <option value="50l_to_1cr">₹50 Lakh – ₹1 Crore (+10% surcharge)</option>
                    <option value="above_1cr">Above ₹1 Crore (+15% max surcharge)</option>
                  </select>
                </label>
                <label className="simple-field">
                  <span className="field-label-inline">
                    Loss in any other shares this year (₹)
                    <InfoTip
                      label="How loss offset works"
                      text="If you sold losing shares this year (or filed losses in previous ITRs within 8 years), those losses subtract from your profit before calculating tax."
                    />
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={simLoss}
                    onChange={(e) => setSimLoss(formatIndianInput(e.target.value))}
                  />
                  {amountHint(simLoss) && <span className="simple-field-hint">{amountHint(simLoss)}</span>}
                </label>
                <label className="simple-field">
                  <span className="field-label-inline">
                    Buying 1 residential house in India with this money? (₹)
                    <InfoTip
                      label="House reinvestment tax saving (Section 54F / Sec 86)"
                      text="For Long-Term share profits (>1 year), investing the sale money into buying 1 house in India (1 yr before or 2 yrs after sale, or constructing in 3 yrs) gives proportional tax exemption up to ₹10 Crore."
                    />
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={simReinvest}
                    onChange={(e) => setSimReinvest(formatIndianInput(e.target.value))}
                  />
                  {amountHint(simReinvest) && <span className="simple-field-hint">{amountHint(simReinvest)}</span>}
                </label>
              </div>

              <div className="simple-tip-list">
                {simResult.holdingPeriodAlternative.applicable && (
                  <div className="simple-tip-card">
                    <div>
                      <h4>1. Wait until 1 year passes before selling</h4>
                      <p>
                        Selling after 12 months cuts your tax rate from <strong>20% down to 12.5%</strong> and unlocks the ₹1.25 Lakh yearly free profit limit.
                      </p>
                      <small>Rule: Long-Term Capital Gains vs Short-Term Capital Gains</small>
                    </div>
                    <span className="simple-tip-badge">
                      Save {rupees(simResult.holdingPeriodAlternative.potentialTaxSavedRupees)}
                    </span>
                  </div>
                )}

                <div className="simple-tip-card">
                  <div>
                    <h4>Use your ₹1,25,000 FREE profit limit every year</h4>
                    <p>
                      If you held shares over 1 year, the first <strong>₹1,25,000 profit every financial year is 100% tax-free</strong>. You can split big sales across March 31 &amp; April 1 to get this free limit twice.
                    </p>
                    <small>Official rule: Section 198 (2025 Act) / Section 112A (1961 Act)</small>
                  </div>
                  <span className={`simple-tip-badge ${simResult.exemptionHarvestingApplied.exemptionAppliedRupees > 0 ? "" : "neutral"}`}>
                    {rupees(simResult.exemptionHarvestingApplied.exemptionAppliedRupees)} tax-free
                  </span>
                </div>

                <div className="simple-tip-card">
                  <div>
                    <h4>Offset your losing stocks against winning profits</h4>
                    <p>
                      Sold another stock at a loss (or have losses declared in past ITRs within 8 years)? Subtract that loss from your profit so you only pay tax on the net gain.
                    </p>
                    <small>Official rule: Sections 108 &amp; 111 (2025 Act) / Sections 70, 71 &amp; 74 (1961 Act)</small>
                  </div>
                  <span className={`simple-tip-badge ${simResult.lossHarvestingApplied.stclUsedRupees > 0 ? "" : "neutral"}`}>
                    {rupees(simResult.lossHarvestingApplied.stclUsedRupees)} offset
                  </span>
                </div>

                <div className="simple-tip-card">
                  <div>
                    <h4>Buy 1 house in India with your sale money (Zero / Lower Tax on ₹1 Crore)</h4>
                    <p>
                      If you invest the total sale money from Long-Term shares into <strong>buying 1 residential house in India</strong> (1 yr before or 2 yrs after sale, or build within 3 yrs — and you do not already own 2+ houses), tax on up to ₹10 Crore is exempt!
                    </p>
                    <small>Official rule: Section 86 (2025 Act) / Section 54F (1961 Act)</small>
                  </div>
                  <span className={`simple-tip-badge ${simResult.reinvestmentReliefApplied.exemptGainRupees > 0 ? "" : "neutral"}`}>
                    {rupees(simResult.reinvestmentReliefApplied.exemptGainRupees)} exempt
                  </span>
                </div>
              </div>
            </section>
          )}

          {activeTab === "rules" && (
            <>
              <section className="simple-tax-card" aria-label="Plain English Indian tax rules">
                <div className="simple-tax-head">
                  <div>
                    <h2>Indian Stock Tax Rules Explained Simply</h2>
                    <p>
                      MoneyFeed automatically monitors official Income Tax Department pages so rates stay up to date when laws change.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="button-secondary"
                    disabled={syncingRules}
                    onClick={() => void refreshRulesFromGov()}
                  >
                    <RefreshCw size={13} className={syncingRules ? "spin-icon" : ""} />
                    {syncingRules ? "Checking gov.in…" : "Refresh official rules"}
                  </button>
                </div>

                <div className="policy-grid">
                  {(ruleReport?.catalog.sections ?? []).map((sec) => (
                    <article key={sec.id} className="policy-card" style={{ padding: 16 }}>
                      <strong style={{ fontSize: 14 }}>{sec.title}</strong>
                      <span className="policy-rate" style={{ fontSize: 13 }}>{sec.rate}</span>
                      <p style={{ fontSize: 13 }}>{sec.summary}</p>
                      <small style={{ fontSize: 11 }}>{sec.act2025} · {sec.act1961}</small>
                    </article>
                  ))}
                </div>

                <div className="tax-planning-card" style={{ marginTop: 18 }}>
                  <div className="empty-icon">
                    <ShieldCheck size={18} />
                  </div>
                  <div className="empty-copy">
                    <p style={{ fontSize: 12 }}>{planning.lossRule}</p>
                    <p style={{ fontSize: 12 }}>{planning.reinvestmentRule}</p>
                    <div className="tax-sources">
                      {planning.sources.map((source) => (
                        <a href={source.url} target="_blank" rel="noreferrer" key={source.url}>
                          {source.label}
                        </a>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              <section className="simple-tax-card" aria-label="Recorded portfolio sales">
                <div className="simple-tax-head" style={{ marginBottom: 12 }}>
                  <div>
                    <h2>Your Sold Shares in MoneyFeed</h2>
                    <p>Any stock sales you record inside your Portfolio appear here by financial year.</p>
                  </div>
                </div>
                {sessionPending ? (
                  <p className="field-help">Checking your account…</p>
                ) : !session ? (
                  <p style={{ fontSize: 14, color: "var(--muted)" }}>
                    <Link href="/login" style={{ color: "var(--green)", fontWeight: 700, textDecoration: "underline" }}>
                      Sign in
                    </Link>{" "}
                    to see your saved share sales here.
                  </p>
                ) : recordsLoadedFor !== session.user.id ? (
                  <p className="field-help">Loading your recorded sales…</p>
                ) : recordsError ? (
                  <p className="collection-notice">Recorded sales are temporarily unavailable.</p>
                ) : recordedYears.length === 0 ? (
                  <p style={{ fontSize: 14, color: "var(--muted)" }}>
                    No sold shares recorded yet. Go to <Link href="/portfolio" style={{ color: "var(--green)", fontWeight: 700 }}>Portfolio</Link> to log a buy or sell.
                  </p>
                ) : (
                  <RecordedYearRows years={recordedYears} />
                )}
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
