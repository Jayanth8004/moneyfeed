import { listedEquityHoldingType, validTaxDate } from "@backend/tax/listed-equity-holding";

export type RecordedSaleForSummary = { acquiredOn: string; soldOn: string; gainBeforeTaxRupees: string };

export type HoldingBucket = { saleCount: number; grossGainsRupees: string; grossLossesRupees: string };

export type RecordedYearSummary = {
  yearLabel: string;
  saleCount: number;
  grossGainsRupees: string;
  grossLossesRupees: string;
  netGainOrLossRupees: string;
  shortTerm: HoldingBucket;
  longTerm: HoldingBucket;
};

function parsePaise(value: string): bigint | null {
  if (!/^-?\d{1,32}(?:\.\d{1,2})?$/.test(value)) return null;
  const negative = value.startsWith("-");
  const [whole, fraction = ""] = (negative ? value.slice(1) : value).split(".");
  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return negative ? -amount : amount;
}

function formatRupees(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  return `${negative ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}

export function summarizeRecordedSales(sales: RecordedSaleForSummary[]):
  { status: "ready"; years: RecordedYearSummary[] } | { status: "unavailable"; reason: string } {
  type Totals = { saleCount: number; gains: bigint; losses: bigint };
  const empty = (): Totals => ({ saleCount: 0, gains: 0n, losses: 0n });
  const grouped = new Map<number, { total: Totals; shortTerm: Totals; longTerm: Totals }>();
  for (const sale of sales) {
    const gain = parsePaise(sale.gainBeforeTaxRupees);
    const holdingType = listedEquityHoldingType(sale.acquiredOn, sale.soldOn);
    if (!validTaxDate(sale.soldOn) || gain === null || !holdingType)
      return { status: "unavailable", reason: "A recorded sale has an invalid holding date or amount." };
    const year = Number(sale.soldOn.slice(0, 4)) - (sale.soldOn.slice(5, 7) < "04" ? 1 : 0);
    const existing = grouped.get(year) ?? { total: empty(), shortTerm: empty(), longTerm: empty() };
    for (const bucket of [existing.total, existing[holdingType === "long_term" ? "longTerm" : "shortTerm"]]) {
      bucket.saleCount++;
      if (gain >= 0n) bucket.gains += gain;
      else bucket.losses -= gain;
    }
    grouped.set(year, existing);
  }
  const bucket = (value: Totals): HoldingBucket => ({ saleCount: value.saleCount,
    grossGainsRupees: formatRupees(value.gains), grossLossesRupees: formatRupees(value.losses) });
  return { status: "ready", years: [...grouped].sort(([a], [b]) => b - a).map(([year, value]) => ({
    yearLabel: `${year >= 2026 ? "Tax Year" : "FY"} ${year}-${String(year + 1).slice(-2)}`,
    saleCount: value.total.saleCount,
    grossGainsRupees: formatRupees(value.total.gains),
    grossLossesRupees: formatRupees(value.total.losses),
    netGainOrLossRupees: formatRupees(value.total.gains - value.total.losses),
    shortTerm: bucket(value.shortTerm), longTerm: bucket(value.longTerm),
  })) };
}
