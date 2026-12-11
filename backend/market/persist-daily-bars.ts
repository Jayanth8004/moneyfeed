import { and, eq, gte, isNull, lte, or } from "drizzle-orm";
import type { db } from "@backend/db";
import { marketDailyBar, marketDataSource, marketIngestionJob, securityMasterHistory } from "@backend/db/schema";
import { ingestDailyBars, type MarketDataLicense, type MarketDataProvider, type MarketDataPurpose } from "./market-data";

type Database = NonNullable<typeof db>;

export async function runDailyBarIngestion(input: {
  database: Database;
  sourceId: string;
  provider: MarketDataProvider;
  purpose: MarketDataPurpose;
  instrumentIds: string[];
  startDate: string;
  endDate: string;
  asOfDate: string;
}): Promise<{ status: "stored"; count: number; jobId: string } | { status: "blocked" | "unavailable"; reason: string }> {
  const [source] = await input.database.select().from(marketDataSource).where(eq(marketDataSource.id, input.sourceId)).limit(1);
  if (!source) return { status: "blocked", reason: "No verified provider agreement is configured." };
  const license: MarketDataLicense = {
    agreementId: source.agreementId,
    provider: source.provider,
    exchanges: source.exchanges,
    permittedFields: source.permittedFields,
    displayToUsers: source.displayToUsers,
    redistribution: source.redistribution,
    historicalResearch: source.historicalResearch,
    modelTraining: source.modelTraining,
    effectiveFrom: source.effectiveFrom,
    expiresOn: source.expiresOn,
    historicalDataFrom: source.historicalDataFrom,
    retentionDays: source.retentionDays,
    verifiedBy: source.verifiedBy,
    verifiedAt: source.verifiedAt?.toISOString() ?? null,
  };
  const ingestion = await ingestDailyBars({ ...input, license });
  if (ingestion.status !== "ready") return ingestion;

  try {
    return await input.database.transaction(async (transaction) => {
      const resolved = [];
      for (const bar of ingestion.records) {
        const identities = await transaction.select({ securityId: securityMasterHistory.securityId })
          .from(securityMasterHistory)
          .where(and(
            eq(securityMasterHistory.sourceId, input.sourceId),
            eq(securityMasterHistory.providerInstrumentId, bar.providerInstrumentId),
            eq(securityMasterHistory.listingStatus, "ACTIVE"),
            lte(securityMasterHistory.validFrom, bar.tradingDate),
            or(isNull(securityMasterHistory.validTo), gte(securityMasterHistory.validTo, bar.tradingDate)),
          )).limit(2);
        if (identities.length !== 1) {
          return { status: "blocked" as const, reason: "A price bar has no unique active security identity for its trading date." };
        }
        resolved.push({ bar, securityId: identities[0].securityId });
      }

      const jobId = crypto.randomUUID();
      const now = new Date();
      await transaction.insert(marketIngestionJob).values({
        id: jobId, sourceId: input.sourceId, purpose: input.purpose, status: "succeeded",
        startDate: input.startDate, endDate: input.endDate, startedAt: now, finishedAt: now,
        recordsAccepted: 0,
      });
      let count = 0;
      for (const { bar, securityId } of resolved) {
        const inserted = await transaction.insert(marketDailyBar).values({
          id: crypto.randomUUID(), sourceId: input.sourceId, ingestionJobId: jobId,
          securityId, providerInstrumentId: bar.providerInstrumentId, tradingDate: bar.tradingDate,
          open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: BigInt(bar.volume),
          currency: bar.currency, adjustmentBasis: bar.adjustmentBasis, sourceVersion: bar.sourceVersion,
          retrievedAt: new Date(bar.retrievedAt),
        }).onConflictDoNothing().returning({ id: marketDailyBar.id });
        count += inserted.length;
      }
      await transaction.update(marketIngestionJob).set({ recordsAccepted: count }).where(eq(marketIngestionJob.id, jobId));
      return { status: "stored" as const, count, jobId };
    });
  } catch {
    return { status: "unavailable", reason: "Market-data storage is temporarily unavailable." };
  }
}
