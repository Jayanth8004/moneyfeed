import type { RecordedYearSummary } from "@backend/tax/recorded-sale-summary";

function inr(value: string): string {
  const negative = value.startsWith("-");
  const [whole, paise = ""] = (negative ? value.slice(1) : value).split(".");
  return `${negative ? "−" : ""}₹${BigInt(whole).toLocaleString("en-IN")}.${paise.padEnd(2, "0")}`;
}

export function RecordedYearRows({ years }: { years: RecordedYearSummary[] }) {
  return <div className="annual-summary">{years.map((year) => <div className="annual-summary-entry" key={year.yearLabel}>
    <div className="annual-summary-row"><div><strong>{year.yearLabel}</strong><span>{year.saleCount} recorded sale{year.saleCount === 1 ? "" : "s"}</span></div>
      <div><span>Gains</span><strong>{inr(year.grossGainsRupees)}</strong></div>
      <div><span>Losses</span><strong>{inr(year.grossLossesRupees)}</strong></div>
      <div><span>Net arithmetic</span><strong>{inr(year.netGainOrLossRupees)}</strong></div></div>
    <details className="annual-term-details"><summary>See holding-period split</summary><div className="annual-term-grid">
      <div><strong>12 months or less</strong><span>{year.shortTerm.saleCount} sale{year.shortTerm.saleCount === 1 ? "" : "s"} · gains {inr(year.shortTerm.grossGainsRupees)} · losses {inr(year.shortTerm.grossLossesRupees)}</span></div>
      <div><strong>More than 12 months</strong><span>{year.longTerm.saleCount} sale{year.longTerm.saleCount === 1 ? "" : "s"} · gains {inr(year.longTerm.grossGainsRupees)} · losses {inr(year.longTerm.grossLossesRupees)}</span></div>
    </div></details>
  </div>)}</div>;
}
