import { and, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";
import type { db } from "@backend/db";
import { marketDataSource, security, securityMasterHistory } from "@backend/db/schema";
import { checkMarketDataLicense, type MarketDataLicense } from "@backend/market/market-data";

type Database = NonNullable<typeof db>;
export const MASTER_MAX_AGE_MS = 7 * 86_400_000;

export type SecuritySearchResult =
  | { status: "ready"; asOf: string; matches: Array<{ securityId: string; symbol: string;
      companyName: string; isin: string | null; provider: string; retrievedAt: string }>;
      truncated: boolean; coverage: "verified_provider_records" }
  | { status: "unavailable"; reason: string };

export function indiaDate(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(now);
  const value = (part: string) => parts.find((item) => item.type === part)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function storedMarketLicense(row: typeof marketDataSource.$inferSelect): MarketDataLicense {
  return { agreementId: row.agreementId, provider: row.provider, exchanges: row.exchanges,
    permittedFields: row.permittedFields, displayToUsers: row.displayToUsers, redistribution: row.redistribution,
    historicalResearch: row.historicalResearch, modelTraining: row.modelTraining,
    effectiveFrom: row.effectiveFrom, expiresOn: row.expiresOn, historicalDataFrom: row.historicalDataFrom,
    retentionDays: row.retentionDays, verifiedBy: row.verifiedBy, verifiedAt: row.verifiedAt?.toISOString() ?? null };
}

export async function searchStoredSecurities(database: Database, query: string,
  now = new Date()): Promise<SecuritySearchResult> {
  if (!Number.isFinite(now.valueOf()) || query.trim().length < 2 || query.trim().length > 80)
    return { status: "unavailable", reason: "Enter 2 to 80 characters to search." };
  const asOf = indiaDate(now);
  const sources = (await database.select().from(marketDataSource)).filter((source) =>
    checkMarketDataLicense(storedMarketLicense(source), { purpose: "user_display", exchange: "NSE",
      field: "security_master", asOf }).allowed);
  if (!sources.length) return { status: "unavailable", reason: "No verified security-master source permits display." };
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  const rows = await database.select({ securityId: securityMasterHistory.securityId,
    sourceId: securityMasterHistory.sourceId, symbol: securityMasterHistory.symbol,
    companyName: securityMasterHistory.companyName, isin: securityMasterHistory.isin,
    retrievedAt: securityMasterHistory.retrievedAt })
    .from(securityMasterHistory).innerJoin(security, eq(securityMasterHistory.securityId, security.id))
    .where(and(inArray(securityMasterHistory.sourceId, sources.map((source) => source.id)),
      eq(security.exchange, "NSE"), eq(securityMasterHistory.listingStatus, "ACTIVE"),
      lte(securityMasterHistory.validFrom, asOf),
      or(isNull(securityMasterHistory.validTo), gte(securityMasterHistory.validTo, asOf)),
      lte(securityMasterHistory.retrievedAt, now)));
  const fresh = rows.filter((row) => now.valueOf() - row.retrievedAt.valueOf() <= MASTER_MAX_AGE_MS);
  if (!fresh.length) return { status: "unavailable", reason: "Verified security-master records are unavailable or stale." };
  const normalized = query.trim().toLocaleLowerCase();
  const exact = fresh.filter((row) => row.symbol.toLocaleLowerCase() === normalized || row.isin?.toLocaleLowerCase() === normalized);
  const candidates = exact.length ? exact : fresh.filter((row) => row.companyName.toLocaleLowerCase().includes(normalized));
  const bySecurity = new Map<string, typeof fresh[number]>();
  for (const row of candidates) {
    const prior = bySecurity.get(row.securityId);
    if (prior && (prior.symbol !== row.symbol || prior.isin !== row.isin || prior.companyName !== row.companyName))
      return { status: "unavailable", reason: "Verified sources disagree about a security identity." };
    if (!prior || prior.retrievedAt < row.retrievedAt) bySecurity.set(row.securityId, row);
  }
  const matches = [...bySecurity.values()].sort((a, b) => a.symbol.localeCompare(b.symbol) || a.securityId.localeCompare(b.securityId));
  return { status: "ready", asOf, truncated: matches.length > 20, coverage: "verified_provider_records",
    matches: matches.slice(0, 20).map((row) => ({ securityId: row.securityId, symbol: row.symbol,
      companyName: row.companyName, isin: row.isin, provider: sourceById.get(row.sourceId)!.provider,
      retrievedAt: row.retrievedAt.toISOString() })) };
}
