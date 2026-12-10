export type RecordedSaleForSummary = { soldOn: string; gainBeforeTaxRupees: string };

export type RecordedYearSummary = {
  yearLabel: string;
  saleCount: number;
  grossGainsRupees: string;
  grossLossesRupees: string;
  netGainOrLossRupees: string;
};

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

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
  const grouped = new Map<number, { saleCount: number; gains: bigint; losses: bigint }>();
  for (const sale of sales) {
    const gain = parsePaise(sale.gainBeforeTaxRupees);
    if (!validDate(sale.soldOn) || gain === null)
      return { status: "unavailable", reason: "A recorded sale has an invalid date or amount." };
    const year = Number(sale.soldOn.slice(0, 4)) - (sale.soldOn.slice(5, 7) < "04" ? 1 : 0);
    const existing = grouped.get(year) ?? { saleCount: 0, gains: 0n, losses: 0n };
    existing.saleCount++;
    if (gain >= 0n) existing.gains += gain;
    else existing.losses -= gain;
    grouped.set(year, existing);
  }
  return { status: "ready", years: [...grouped].sort(([a], [b]) => b - a).map(([year, value]) => ({
    yearLabel: `${year >= 2026 ? "Tax Year" : "FY"} ${year}-${String(year + 1).slice(-2)}`,
    saleCount: value.saleCount,
    grossGainsRupees: formatRupees(value.gains),
    grossLossesRupees: formatRupees(value.losses),
    netGainOrLossRupees: formatRupees(value.gains - value.losses),
  })) };
}
