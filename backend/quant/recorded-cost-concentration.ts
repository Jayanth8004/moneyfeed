type Lot = { id: string; isin: string; issuerLabel: string; quantity: number; unitCostRupees: string };
type Sale = { id: string; lotId: string; quantity: number };

export type RecordedCostConcentration =
  | { status: "empty" }
  | { status: "unavailable"; reason: string }
  | { status: "ready"; totalRecordedCostRupees: string; holdingCount: number;
      holdings: { isin: string; issuerLabel: string; remainingShares: number;
        recordedCostRupees: string; shareBasisPoints: number }[] };

function paise(value: string): bigint | null {
  if (!/^\d{1,14}(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function rupees(value: bigint): string {
  return `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;
}

export function summarizeRecordedCostConcentration(lots: Lot[], sales: Sale[]): RecordedCostConcentration {
  const unavailable = (): RecordedCostConcentration => ({ status: "unavailable",
    reason: "Recorded cost concentration is unavailable. Check the purchase and sale records." });
  const lotIds = new Set<string>();
  const salesByLot = new Map<string, number>();
  const saleIds = new Set<string>();
  for (const sale of sales) {
    if (!sale.id || saleIds.has(sale.id) || !sale.lotId || !Number.isSafeInteger(sale.quantity) || sale.quantity < 1)
      return unavailable();
    saleIds.add(sale.id);
    const used = (salesByLot.get(sale.lotId) ?? 0) + sale.quantity;
    if (!Number.isSafeInteger(used)) return unavailable();
    salesByLot.set(sale.lotId, used);
  }

  const byIsin = new Map<string, { issuerLabel: string; remainingShares: number; recordedCostPaise: bigint }>();
  for (const lot of lots) {
    const cost = paise(lot.unitCostRupees);
    if (!lot.id || lotIds.has(lot.id) || !/^[A-Z0-9]{12}$/.test(lot.isin) ||
        !lot.issuerLabel.trim() || !Number.isSafeInteger(lot.quantity) || lot.quantity < 1 || cost === null)
      return unavailable();
    lotIds.add(lot.id);
    const remaining = lot.quantity - (salesByLot.get(lot.id) ?? 0);
    if (remaining < 0) return unavailable();
    if (remaining === 0) continue;
    const prior = byIsin.get(lot.isin);
    if (prior && prior.issuerLabel.trim().toLowerCase() !== lot.issuerLabel.trim().toLowerCase()) return unavailable();
    const shares = (prior?.remainingShares ?? 0) + remaining;
    if (!Number.isSafeInteger(shares)) return unavailable();
    byIsin.set(lot.isin, { issuerLabel: prior?.issuerLabel ?? lot.issuerLabel,
      remainingShares: shares, recordedCostPaise: (prior?.recordedCostPaise ?? 0n) + cost * BigInt(remaining) });
  }
  if ([...salesByLot.keys()].some((id) => !lotIds.has(id))) return unavailable();
  if (byIsin.size === 0) return { status: "empty" };
  const total = [...byIsin.values()].reduce((sum, item) => sum + item.recordedCostPaise, 0n);
  if (total === 0n) return unavailable();
  const holdings = [...byIsin.entries()]
    .sort(([isinA, a], [isinB, b]) => a.recordedCostPaise === b.recordedCostPaise
      ? isinA.localeCompare(isinB) : a.recordedCostPaise > b.recordedCostPaise ? -1 : 1)
    .map(([isin, item]) => ({ isin, issuerLabel: item.issuerLabel,
    remainingShares: item.remainingShares, recordedCostRupees: rupees(item.recordedCostPaise),
    shareBasisPoints: Number((item.recordedCostPaise * 10_000n + total / 2n) / total) }));
  return { status: "ready", totalRecordedCostRupees: rupees(total), holdingCount: holdings.length, holdings };
}
