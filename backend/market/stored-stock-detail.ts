import { and, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";
import type { db } from "@backend/db";
import { marketDailyBar, marketDataSource, security, securityMasterHistory } from "@backend/db/schema";
import { checkMarketDataLicense } from "@backend/market/market-data";
import { indiaDate, MASTER_MAX_AGE_MS, storedMarketLicense } from "@backend/market/search-stored-securities";

type Database = NonNullable<typeof db>;
const DAY_MS = 86_400_000;
type Close = { tradingDate: string; closeRupees: string; retrievedAt: string; provider: string };

export type StoredStockDetail =
  | { status: "unavailable"; reason: string }
  | { status: "ready"; securityId: string; symbol: string; companyName: string; isin: string | null;
      identityProvider: string; identityRetrievedAt: string; asOf: string;
      price: { status: "ready"; latest: Close; history: Close[] } | { status: "unavailable"; reason: string } };

function unavailable(reason: string): StoredStockDetail { return { status: "unavailable", reason }; }

export async function getStoredStockDetail(database: Database, securityId: string,
  now = new Date()): Promise<StoredStockDetail> {
  if (!securityId.trim() || securityId.length > 120 || !Number.isFinite(now.valueOf()))
    return unavailable("Security identity is invalid.");
  const asOf = indiaDate(now);
  const sources = await database.select().from(marketDataSource);
  const masterSources = sources.filter((source) => checkMarketDataLicense(storedMarketLicense(source),
    { purpose: "user_display", exchange: "NSE", field: "security_master", asOf }).allowed);
  if (!masterSources.length) return unavailable("No verified security-master source permits display.");
  const identities = await database.select({ symbol: securityMasterHistory.symbol,
    companyName: securityMasterHistory.companyName, isin: securityMasterHistory.isin,
    sourceId: securityMasterHistory.sourceId, retrievedAt: securityMasterHistory.retrievedAt })
    .from(securityMasterHistory).innerJoin(security, eq(securityMasterHistory.securityId, security.id))
    .where(and(eq(securityMasterHistory.securityId, securityId), eq(security.exchange, "NSE"),
      inArray(securityMasterHistory.sourceId, masterSources.map((source) => source.id)),
      eq(securityMasterHistory.listingStatus, "ACTIVE"),
      lte(securityMasterHistory.validFrom, asOf),
      or(isNull(securityMasterHistory.validTo), gte(securityMasterHistory.validTo, asOf)),
      lte(securityMasterHistory.retrievedAt, now)));
  const fresh = identities.filter((row) => now.valueOf() - row.retrievedAt.valueOf() <= MASTER_MAX_AGE_MS);
  if (!fresh.length) return unavailable("Verified security identity is unavailable or stale.");
  const identity = fresh[0];
  if (fresh.some((row) => row.symbol !== identity.symbol || row.companyName !== identity.companyName || row.isin !== identity.isin))
    return unavailable("Verified sources disagree about this security identity.");
  const masterSource = masterSources.find((source) => source.id === identity.sourceId)!;
  const priceUnavailable = (reason: string): StoredStockDetail => ({ status: "ready", securityId,
    symbol: identity.symbol, companyName: identity.companyName, isin: identity.isin,
    identityProvider: masterSource.provider, identityRetrievedAt: identity.retrievedAt.toISOString(),
    asOf, price: { status: "unavailable", reason } });
  const barSources = sources.filter((source) => checkMarketDataLicense(storedMarketLicense(source),
    { purpose: "user_display", exchange: "NSE", field: "daily_ohlcv", asOf }).allowed);
  if (!barSources.length) return priceUnavailable("No verified daily-price source permits display.");
  const rows = await database.select({ id: marketDailyBar.id, sourceId: marketDailyBar.sourceId,
    providerInstrumentId: marketDailyBar.providerInstrumentId, tradingDate: marketDailyBar.tradingDate,
    close: marketDailyBar.close, currency: marketDailyBar.currency,
    adjustmentBasis: marketDailyBar.adjustmentBasis, sourceVersion: marketDailyBar.sourceVersion,
    retrievedAt: marketDailyBar.retrievedAt, supersedesBarId: marketDailyBar.supersedesBarId })
    .from(marketDailyBar).where(and(eq(marketDailyBar.securityId, securityId),
      inArray(marketDailyBar.sourceId, barSources.map((source) => source.id)),
      lte(marketDailyBar.retrievedAt, now), lte(marketDailyBar.tradingDate, asOf)))
    .limit(5000);
  if (rows.length === 5000) return priceUnavailable("Price history exceeds the supported review window.");
  const eligible = rows.filter((row) => {
    const source = barSources.find((item) => item.id === row.sourceId)!;
    return row.tradingDate < asOf && row.adjustmentBasis === "unadjusted" && row.currency === "INR" &&
      row.sourceVersion.trim() &&
      (source.historicalDataFrom === null || row.tradingDate >= source.historicalDataFrom) &&
      (source.retentionDays === null || now.valueOf() - row.retrievedAt.valueOf() <= source.retentionDays * DAY_MS);
  });
  if (!eligible.length) return priceUnavailable("No eligible dated INR close is available.");
  if (new Set(eligible.map((row) => row.sourceId)).size !== 1)
    return priceUnavailable("Multiple price providers require reconciliation before display.");
  const source = barSources.find((item) => item.id === eligible[0].sourceId)!;
  const byDate = new Map<string, typeof eligible>();
  for (const row of eligible) byDate.set(row.tradingDate, [...(byDate.get(row.tradingDate) ?? []), row]);
  const selected: Close[] = [];
  for (const [tradingDate, versions] of byDate) {
    const ids = new Set(versions.map((row) => row.id));
    if (versions.some((row) => row.providerInstrumentId !== versions[0].providerInstrumentId ||
        row.supersedesBarId !== null && !ids.has(row.supersedesBarId)))
      return priceUnavailable("Price revisions have conflicting or incomplete lineage.");
    const superseded = new Set(versions.map((row) => row.supersedesBarId).filter((id): id is string => id !== null));
    const leaves = versions.filter((row) => !superseded.has(row.id));
    if (leaves.length !== 1 || !Number.isFinite(Number(leaves[0].close)) || Number(leaves[0].close) <= 0)
      return priceUnavailable("Price revisions are ambiguous or invalid.");
    selected.push({ tradingDate, closeRupees: leaves[0].close,
      retrievedAt: leaves[0].retrievedAt.toISOString(), provider: source.provider });
  }
  selected.sort((a, b) => a.tradingDate.localeCompare(b.tradingDate));
  const latest = selected.at(-1)!;
  if (Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${latest.tradingDate}T00:00:00Z`) > MASTER_MAX_AGE_MS)
    return priceUnavailable("The latest dated close is stale.");
  return { status: "ready", securityId, symbol: identity.symbol, companyName: identity.companyName,
    isin: identity.isin, identityProvider: masterSource.provider, identityRetrievedAt: identity.retrievedAt.toISOString(),
    asOf, price: { status: "ready", latest, history: selected.slice(-30) } };
}
