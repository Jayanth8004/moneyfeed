export function isNseMarketOpen(now = new Date()): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const weekday = parts.find((p) => p.type === "weekday")?.value ?? "";
  if (weekday === "Sat" || weekday === "Sun") return false;

  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  const totalMinutes = hour * 60 + minute;

  // NSE Pre-Open (09:00 IST) through closing settlement (15:40 IST)
  return totalMinutes >= 9 * 60 && totalMinutes <= 15 * 60 + 40;
}

export function getLiveRefreshIntervalMs(marketState?: string): number {
  if (marketState === "REGULAR" || isNseMarketOpen()) {
    return 15_000;
  }
  return 60_000;
}
