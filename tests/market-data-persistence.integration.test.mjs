import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import * as schema from "../backend/db/schema.ts";
import { marketDailyBar, marketDataSource, marketIngestionJob, security, securityMasterHistory } from "../backend/db/schema.ts";
import { runDailyBarIngestion } from "../backend/market/persist-daily-bars.ts";

async function createTestDatabase() {
  const client = new PGlite();
  const files = (await readdir(new URL("../drizzle/", import.meta.url))).filter((name) => /^\d+.*\.sql$/.test(name)).sort();
  for (const file of files) {
    const sql = await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8");
    await client.exec(sql.replaceAll("--> statement-breakpoint", ""));
  }
  return { client, database: drizzle(client, { schema }) };
}

async function seedLineage(database) {
  await database.insert(marketDataSource).values({
    id: "source-test", provider: "synthetic-provider", agreementId: "synthetic-agreement", exchanges: ["NSE"],
    permittedFields: ["daily_ohlcv"], displayToUsers: false, redistribution: false,
    historicalResearch: false, modelTraining: false, effectiveFrom: "2026-01-01",
    expiresOn: "2026-12-31", historicalDataFrom: "2026-01-01", retentionDays: 30,
    verifiedBy: "synthetic-reviewer", verifiedAt: new Date("2026-01-01T00:00:00Z"),
  });
  await database.insert(marketIngestionJob).values({ id: "job-test", sourceId: "source-test", purpose: "user_display",
    status: "succeeded", startDate: "2026-12-09", endDate: "2026-12-09", startedAt: new Date("2026-12-10T12:00:00Z"),
    finishedAt: new Date("2026-12-10T12:00:01Z"), recordsAccepted: 1 });
  await database.insert(security).values({ id: "security-test", exchange: "NSE" });
}

test("market-data migrations persist source, license metadata, job, and point-in-time security provenance", async (t) => {
  const { client, database } = await createTestDatabase();
  t.after(() => client.close());
  await seedLineage(database);
  await database.insert(securityMasterHistory).values({
    id: "identity-test", securityId: "security-test", sourceId: "source-test", providerInstrumentId: "provider-id-test",
    symbol: "TESTCO", companyName: "Synthetic Test Company", isin: "INE123456789", listingStatus: "ACTIVE",
    validFrom: "2026-01-01", sourceVersion: "fixture-v1", retrievedAt: new Date("2026-12-10T12:00:00Z"),
  });
  await database.insert(marketDailyBar).values({
    id: "bar-test", securityId: "security-test", sourceId: "source-test", ingestionJobId: "job-test",
    providerInstrumentId: "provider-id-test", tradingDate: "2026-12-09", open: "100.000000", high: "105.000000",
    low: "99.500000", close: "104.250000", volume: 1000n, currency: "INR", adjustmentBasis: "unadjusted",
    sourceVersion: "fixture-v1", retrievedAt: new Date("2026-12-10T12:00:00Z"),
  });

  const [bar] = await database.select().from(marketDailyBar);
  assert.equal(bar.close, "104.250000");
  assert.equal(bar.sourceId, "source-test");
  assert.equal(bar.ingestionJobId, "job-test");
  assert.equal(bar.providerInstrumentId, "provider-id-test");
  assert.equal(bar.adjustmentBasis, "unadjusted");
  const [history] = await database.select().from(securityMasterHistory);
  assert.equal(history.validFrom, "2026-01-01");
  assert.equal(history.sourceVersion, "fixture-v1");

  await database.insert(marketDailyBar).values({
    id: "bar-correction-test", securityId: "security-test", sourceId: "source-test", ingestionJobId: "job-test",
    providerInstrumentId: "provider-id-test", tradingDate: "2026-12-09", open: "100.000000", high: "106.000000",
    low: "99.500000", close: "105.000000", volume: 1001n, currency: "INR", adjustmentBasis: "unadjusted",
    sourceVersion: "fixture-v2", retrievedAt: new Date("2026-12-10T13:00:00Z"), supersedesBarId: "bar-test",
  });
  const versions = await database.select().from(marketDailyBar).where(eq(marketDailyBar.securityId, "security-test"));
  assert.equal(versions.length, 2);
  assert.equal(versions.find(({ id }) => id === "bar-correction-test")?.supersedesBarId, "bar-test");
});

test("market-data database constraints reject impossible bars and untracked observations", async (t) => {
  const { client, database } = await createTestDatabase();
  t.after(() => client.close());
  await seedLineage(database);
  const impossible = database.insert(marketDailyBar).values({
    id: "bad-bar-test", securityId: "security-test", sourceId: "source-test", ingestionJobId: "job-test",
    providerInstrumentId: "provider-id-test", tradingDate: "2026-12-09", open: "100", high: "101",
    low: "99", close: "102", volume: 1000n, currency: "INR", adjustmentBasis: "unadjusted",
    sourceVersion: "fixture-v1", retrievedAt: new Date("2026-12-10T12:00:00Z"),
  });
  await assert.rejects(impossible, (error) => error.cause?.code === "23514");

  const missingJob = database.insert(marketDailyBar).values({
    id: "orphan-bar-test", securityId: "security-test", sourceId: "source-test", ingestionJobId: "missing-job",
    providerInstrumentId: "provider-id-test", tradingDate: "2026-12-09", open: "100", high: "101",
    low: "99", close: "100", volume: 1000n, currency: "INR", adjustmentBasis: "unadjusted",
    sourceVersion: "fixture-v1", retrievedAt: new Date("2026-12-10T12:00:00Z"),
  });
  await assert.rejects(missingJob, (error) => error.cause?.code === "23503");

  await database.insert(marketDataSource).values({
    id: "source-other-test", provider: "other-synthetic-provider", agreementId: "other-synthetic-agreement",
    exchanges: ["NSE"], permittedFields: ["daily_ohlcv"], displayToUsers: false, redistribution: false,
    historicalResearch: false, modelTraining: false, effectiveFrom: "2026-01-01", expiresOn: "2026-12-31",
    retentionDays: 30, verifiedBy: "synthetic-reviewer", verifiedAt: new Date("2026-01-01T00:00:00Z"),
  });
  const mismatchedProvenance = database.insert(marketDailyBar).values({
    id: "mismatched-bar-test", securityId: "security-test", sourceId: "source-other-test", ingestionJobId: "job-test",
    providerInstrumentId: "provider-id-test", tradingDate: "2026-12-09", open: "100", high: "101",
    low: "99", close: "100", volume: 1000n, currency: "INR", adjustmentBasis: "unadjusted",
    sourceVersion: "fixture-v1", retrievedAt: new Date("2026-12-10T12:00:00Z"),
  });
  await assert.rejects(mismatchedProvenance, (error) => error.cause?.code === "23503");
});

test("ingestion stores a validated bar only against its unique dated identity and verified source", async (t) => {
  const { client, database } = await createTestDatabase();
  t.after(() => client.close());
  await seedLineage(database);
  await database.update(marketDataSource).set({ displayToUsers: true, redistribution: true }).where(eq(marketDataSource.id, "source-test"));
  const request = {
    database, sourceId: "source-test", purpose: "user_display", instrumentIds: ["provider-id-test"],
    startDate: "2026-12-09", endDate: "2026-12-09", asOfDate: "2026-12-10",
    provider: { providerId: "synthetic-provider", async fetchDailyBars() { return {
      sourceVersion: "fixture-v1", retrievedAt: "2026-12-10T12:00:00Z", adjustmentBasis: "unadjusted",
      bars: [{ providerInstrumentId: "provider-id-test", tradingDate: "2026-12-09", open: "100.00", high: "105.00", low: "99.50", close: "104.25", volume: "1000", currency: "INR" }],
    }; } },
  };
  const unmatched = await runDailyBarIngestion(request);
  assert.equal(unmatched.status, "blocked");
  assert.equal((await database.select().from(marketDailyBar)).length, 0);

  await database.insert(securityMasterHistory).values({ id: "dated-identity-test", securityId: "security-test",
    sourceId: "source-test", providerInstrumentId: "provider-id-test", symbol: "TESTCO", companyName: "Synthetic Test Company",
    listingStatus: "ACTIVE", validFrom: "2026-01-01", sourceVersion: "fixture-v1",
    retrievedAt: new Date("2026-12-10T12:00:00Z") });
  const result = await runDailyBarIngestion(request);
  assert.equal(result.status, "stored");
  if (result.status !== "stored") return;
  assert.equal(result.count, 1);
  const [bar] = await database.select().from(marketDailyBar);
  assert.equal(bar.securityId, "security-test");
  assert.equal(bar.ingestionJobId, result.jobId);
  const replay = await runDailyBarIngestion(request);
  assert.equal(replay.status, "stored");
  if (replay.status === "stored") assert.equal(replay.count, 0);
});
