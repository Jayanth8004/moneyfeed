export function validTaxDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

export function listedEquityHoldingType(acquiredOn: string, transferredOn: string, holdingPeriodMonths = 12):
  "short_term" | "long_term" | null {
  if (!validTaxDate(acquiredOn) || !validTaxDate(transferredOn) || acquiredOn > transferredOn ||
      !Number.isInteger(holdingPeriodMonths) || holdingPeriodMonths <= 0) return null;
  const [year, month, day] = acquiredOn.split("-").map(Number);
  const targetMonthIndex = month - 1 + holdingPeriodMonths;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const targetMonth = targetMonthIndex % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const anniversary = `${targetYear}-${String(targetMonth + 1).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
  return transferredOn > anniversary ? "long_term" : "short_term";
}
