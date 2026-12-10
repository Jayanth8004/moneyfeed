export type PortfolioSaleInput = {
  lotId: string;
  soldOn: string;
  quantity: number;
  unitSalePriceRupees: string;
  transferExpensesRupees: string;
};

function validDate(value: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value > today) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

export function parsePortfolioSaleInput(value: unknown, today: string): PortfolioSaleInput | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  if (typeof item.lotId !== "string" || !/^[0-9a-f-]{36}$/i.test(item.lotId) ||
      typeof item.soldOn !== "string" || !validDate(item.soldOn, today) ||
      typeof item.quantity !== "number" || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 2_147_483_647 ||
      typeof item.unitSalePriceRupees !== "string" || !/^\d{1,14}(?:\.\d{1,2})?$/.test(item.unitSalePriceRupees) ||
      typeof item.transferExpensesRupees !== "string" || !/^\d{1,14}(?:\.\d{1,2})?$/.test(item.transferExpensesRupees)) return null;
  return { lotId: item.lotId, soldOn: item.soldOn, quantity: item.quantity,
    unitSalePriceRupees: item.unitSalePriceRupees, transferExpensesRupees: item.transferExpensesRupees };
}
