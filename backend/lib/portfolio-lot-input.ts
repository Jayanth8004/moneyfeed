export type PortfolioLotInput = {
  isin: string;
  issuerLabel: string;
  acquiredOn: string;
  quantity: number;
  unitCostRupees: string;
};

export function validIsin(value: string): boolean {
  if (!/^IN[A-Z0-9]{9}[0-9]$/.test(value)) return false;
  const digits = [...value].map((character) => /[0-9]/.test(character) ? character : String(character.charCodeAt(0) - 55)).join("");
  let sum = 0;
  let double = false;
  for (let index = digits.length - 1; index >= 0; index--) {
    let digit = Number(digits[index]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

function validDate(value: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value > today) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

export function parsePortfolioLotInput(value: unknown, today: string): PortfolioLotInput | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const isin = typeof record.isin === "string" ? record.isin.trim().toUpperCase() : "";
  const issuerLabel = typeof record.issuerLabel === "string" ? record.issuerLabel.trim() : "";
  const acquiredOn = record.acquiredOn;
  const quantity = record.quantity;
  const unitCostRupees = record.unitCostRupees;
  if (!validIsin(isin) || issuerLabel.length < 1 || issuerLabel.length > 120 ||
      typeof acquiredOn !== "string" || !validDate(acquiredOn, today) ||
      typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 2_147_483_647 ||
      typeof unitCostRupees !== "string" || !/^\d{1,14}(?:\.\d{1,2})?$/.test(unitCostRupees)) return null;
  const [whole, paise = ""] = unitCostRupees.split(".");
  return { isin, issuerLabel, acquiredOn, quantity, unitCostRupees: `${BigInt(whole)}.${paise.padEnd(2, "0")}` };
}
