import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import * as schema from "../backend/db/schema.ts";
import { marketDailyBar, marketDataSource, marketIngestionJob, security, securityMasterHistory } from "../backend/db/schema.ts";
import { getStoredStockDetail } from "../backend/market/stored-stock-detail.ts";

async function fixture(t) {
  const client = new PGlite();
  t.after(() => client.close());
  const files = (await readdir(new URL("../drizzle/", import.meta.url))).filter((name) => /^\d+.*\.sql$/.test(name)).sort();
  for (const file of files) await client.exec((await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8")).replaceAll("--> statement-breakpoint", ""));
  const database = drizzle(client, { schema });
  await database.insert(marketDataSource).values({ id: "source-test", provider: "synthetic-test-provider",
    agreementId: "synthetic-test-agreement", exchanges: ["NSE"], permittedFields: ["security_master", "daily_ohlcv"],
    displayToUsers: true, redistribution: true, historicalResearch: false, modelTraining: false,
    effectiveFrom: "2026-01-01", expiresOn: "2026-12-31", historicalDataFrom: "2026-01-01", retentionDays: 30,
    verifiedBy: "test-only-reviewer", verifiedAt: new Date("2026-12-01T00:00:00Z") });
  await database.insert(security).values({ id: "security-test", exchange: "NSE" });
  await database.insert(securityMasterHistory).values({ id: "identity-test", securityId: "security-test",
    sourceId: "source-test", providerInstrumentId: "provider-id-test", symbol: "TESTCO",
    companyName: "Synthetic Test Company", isin: "INE123456789", listingStatus: "ACTIVE",
    validFrom: "2026-01-01", sourceVersion: "fixture-v1", retrievedAt: new Date("2026-12-10T12:00:00Z") });
  await database.insert(marketIngestionJob).values({ id: "job-test", sourceId: "source-test", purpose: "user_display",
    status: "succeeded", startDate: "2026-12-09", endDate: "2026-12-09",
    startedAt: new Date("2026-12-10T12:00:00Z"), finishedAt: new Date("2026-12-10T12:00:01Z"), recordsAccepted: 1 });
  const addBar = (id, close, supersedesBarId = null) => database.insert(marketDailyBar).values({
    id, securityId: "security-test", sourceId: "source-test", ingestionJobId: "job-test",
    providerInstrumentId: "provider-id-test", tradingDate: "2026-12-09", open: "100", high: "110",
    low: "99", close, volume: 1000n, currency: "INR", adjustmentBasis: "unadjusted",
    sourceVersion: `fixture-${id}`, retrievedAt: new Date("2026-12-10T12:00:00Z"), supersedesBarId });
  return { database, addBar };
}

const asOf = new Date("2026-12-11T10:00:00Z");

test("stock detail displays only rights-cleared identity and dated close with provenance", async (t) => {
  const { database, addBar } = await fixture(t);
  await addBar("bar-v1", "104.250000");
  const result = await getStoredStockDetail(database, "security-test", asOf);
  assert.equal(result.status, "ready");
  assert.equal(result.symbol, "TESTCO");
  assert.equal(result.price.status, "ready");
  assert.equal(result.price.latest.closeRupees, "104.250000");
  assert.equal(result.price.latest.tradingDate, "2026-12-09");
  assert.equal(result.price.latest.provider, "synthetic-test-provider");
});

test("stock detail withholds price when daily display rights are removed", async (t) => {
  const { database, addBar } = await fixture(t);
  await addBar("bar-v1", "104.250000");
  await database.update(marketDataSource).set({ permittedFields: ["security_master"] }).where(eq(marketDataSource.id, "source-test"));
  const result = await getStoredStockDetail(database, "security-test", asOf);
  assert.equal(result.status, "ready");
  assert.equal(result.price.status, "unavailable");
});

test("stock detail selects a single correction leaf and withholds ambiguous revisions", async (t) => {
  const { database, addBar } = await fixture(t);
  await addBar("bar-v1", "104.250000");
  await addBar("bar-v2", "105.000000", "bar-v1");
  const corrected = await getStoredStockDetail(database, "security-test", asOf);
  assert.equal(corrected.price.status, "ready");
  assert.equal(corrected.price.latest.closeRupees, "105.000000");
  await addBar("bar-v3", "106.000000", "bar-v1");
  const ambiguous = await getStoredStockDetail(database, "security-test", asOf);
  assert.equal(ambiguous.price.status, "unavailable");
});

test("stock detail withholds stale identities and stale closes", async (t) => {
  const { database, addBar } = await fixture(t);
  await addBar("bar-v1", "104.250000");
  const future = new Date("2026-12-29T10:00:00Z");
  const result = await getStoredStockDetail(database, "security-test", future);
  assert.equal(result.status, "unavailable");
});
