export const TAX_PREFILL_SESSION_KEY = "moneyfeed:tax-sale-prefill:v1";

export type PortfolioSaleTaxPrefill = {
  acquiredOn: string;
  transferredOn: string;
  acquisitionCostRupees: string;
  saleProceedsRupees: string;
  transferExpensesRupees: string;
};

type RecordedSale = {
  acquiredOn: string;
  soldOn: string;
  quantity: number;
  unitCostRupees: string;
  unitSalePriceRupees: string;
  transferExpensesRupees: string;
};

const amountPattern = /^\d{1,14}(?:\.\d{1,2})?$/;

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function paise(value: string): bigint {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function formatRupees(value: bigint): string {
  return `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;
}

export function prefillFromPortfolioSale(sale: RecordedSale): PortfolioSaleTaxPrefill | null {
  if (!validDate(sale.acquiredOn) || !validDate(sale.soldOn) || sale.soldOn < sale.acquiredOn ||
      !Number.isSafeInteger(sale.quantity) || sale.quantity < 1 ||
      !amountPattern.test(sale.unitCostRupees) || !amountPattern.test(sale.unitSalePriceRupees) ||
      !amountPattern.test(sale.transferExpensesRupees)) return null;
  const acquisitionCostRupees = formatRupees(paise(sale.unitCostRupees) * BigInt(sale.quantity));
  const saleProceedsRupees = formatRupees(paise(sale.unitSalePriceRupees) * BigInt(sale.quantity));
  if (!amountPattern.test(acquisitionCostRupees) || !amountPattern.test(saleProceedsRupees)) return null;
  return {
    acquiredOn: sale.acquiredOn, transferredOn: sale.soldOn,
    acquisitionCostRupees, saleProceedsRupees,
    transferExpensesRupees: formatRupees(paise(sale.transferExpensesRupees)),
  };
}

export function parseStoredTaxPrefill(value: unknown): PortfolioSaleTaxPrefill | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  if (typeof item.acquiredOn !== "string" || typeof item.transferredOn !== "string" ||
      !validDate(item.acquiredOn) || !validDate(item.transferredOn) || item.transferredOn < item.acquiredOn ||
      typeof item.acquisitionCostRupees !== "string" || !amountPattern.test(item.acquisitionCostRupees) ||
      typeof item.saleProceedsRupees !== "string" || !amountPattern.test(item.saleProceedsRupees) ||
      typeof item.transferExpensesRupees !== "string" || !amountPattern.test(item.transferExpensesRupees)) return null;
  return {
    acquiredOn: item.acquiredOn, transferredOn: item.transferredOn,
    acquisitionCostRupees: item.acquisitionCostRupees,
    saleProceedsRupees: item.saleProceedsRupees,
    transferExpensesRupees: item.transferExpensesRupees,
  };
}
