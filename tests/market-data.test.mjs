import assert from "node:assert/strict";
import { test } from "node:test";
import { checkMarketDataLicense, ingestDailyBars, validateDailyBars } from "../backend/market/market-data.ts";

// Synthetic TEST-ONLY records. No values represent NSE trading or an actual provider agreement.
const license = {
  agreementId: "test-agreement",
  provider: "synthetic-provider",
  exchanges: ["NSE"],
  permittedFields: ["daily_ohlcv"],
  displayToUsers: true,
  redistribution: true,
  historicalResearch: true,
  modelTraining: false,
  effectiveFrom: "2026-01-01",
  expiresOn: "2026-12-31",
  historicalDataFrom: "2026-01-01",
  retentionDays: 365,
  verifiedBy: "test-reviewer",
  verifiedAt: "2026-01-01T00:00:00Z",
};
const source = {
  provider: "synthetic-provider",
  agreementId: "test-agreement",
  sourceVersion: "fixture-v1",
  retrievedAt: "2026-12-10T12:00:00Z",
  adjustmentBasis: "unadjusted",
};
const bars = [{ providerInstrumentId: "test-id", tradingDate: "2026-12-09", open: "100.00", high: "105.00", low: "99.50", close: "104.25", volume: "1000", currency: "INR" }];

test("market data is not eligible for display without a verified active agreement covering it", () => {
  assert.equal(checkMarketDataLicense(null, { purpose: "user_display", exchange: "NSE", field: "daily_ohlcv", asOf: "2026-12-10" }).allowed, false);
  assert.equal(checkMarketDataLicense({ ...license, redistribution: false }, { purpose: "user_display", exchange: "NSE", field: "daily_ohlcv", asOf: "2026-12-10" }).allowed, false);
  assert.equal(checkMarketDataLicense({ ...license, modelTraining: true }, { purpose: "model_training", exchange: "NSE", field: "daily_ohlcv", asOf: "2026-12-10" }).allowed, true);
  assert.equal(checkMarketDataLicense(license, { purpose: "model_training", exchange: "NSE", field: "daily_ohlcv", asOf: "2026-12-10" }).allowed, false);
  assert.equal(checkMarketDataLicense(license, { purpose: "user_display", exchange: "NSE", field: "daily_ohlcv", asOf: "2027-01-01" }).allowed, false);
});

test("daily bars retain agreement and adjustment provenance after OHLCV validation", () => {
  const result = validateDailyBars(bars, source);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.records[0].sourceAgreementId, "test-agreement");
  assert.equal(result.records[0].adjustmentBasis, "unadjusted");
  assert.equal(result.records[0].exchange, "NSE");
});

test("daily bars reject impossible OHLC, duplicate dates, and invalid volume", () => {
  const result = validateDailyBars([
    ...bars,
    { ...bars[0], close: "99.00", volume: "-1" },
  ], source);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.errors.some(({ code }) => code === "inconsistent_ohlc"));
    assert.ok(result.errors.some(({ code }) => code === "duplicate_instrument_date"));
    assert.ok(result.errors.some(({ code }) => code === "invalid_volume"));
  }
});

test("daily bars reject missing provenance, malformed dates, and unsupported currency", () => {
  assert.equal(validateDailyBars(bars, { ...source, agreementId: "" }).ok, false);
  const result = validateDailyBars([{ ...bars[0], tradingDate: "2026-02-30", currency: "USD" }], source);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.errors.some(({ code }) => code === "invalid_trading_date"));
    assert.ok(result.errors.some(({ code }) => code === "unsupported_currency"));
  }
});

test("ingestion fails closed before calling a provider without display rights", async () => {
  let requested = false;
  const result = await ingestDailyBars({
    provider: { providerId: "synthetic-provider", async fetchDailyBars() { requested = true; return { ...source, bars }; } },
    license: { ...license, redistribution: false }, purpose: "user_display", instrumentIds: ["test-id"],
    startDate: "2026-12-01", endDate: "2026-12-10", asOfDate: "2026-12-10",
  });
  assert.equal(result.status, "blocked");
  assert.equal(requested, false);
});

test("ingestion verifies provider scope and returns validated provenance", async () => {
  const provider = { providerId: "synthetic-provider", async fetchDailyBars() { return { ...source, bars }; } };
  const result = await ingestDailyBars({ provider, license, purpose: "user_display", instrumentIds: ["test-id"],
    startDate: "2026-12-01", endDate: "2026-12-10", asOfDate: "2026-12-10" });
  assert.equal(result.status, "ready");
  if (result.status === "ready") assert.equal(result.records[0].sourceAgreementId, "test-agreement");

  const mismatch = await ingestDailyBars({ provider: { ...provider, providerId: "other-provider" }, license,
    purpose: "user_display", instrumentIds: ["test-id"], startDate: "2026-12-01", endDate: "2026-12-10", asOfDate: "2026-12-10" });
  assert.equal(mismatch.status, "blocked");
});

test("ingestion hides provider errors and rejects out-of-scope responses", async () => {
  const failed = await ingestDailyBars({ provider: { providerId: "synthetic-provider", async fetchDailyBars() { throw new Error("secret endpoint details"); } },
    license, purpose: "user_display", instrumentIds: ["test-id"], startDate: "2026-12-01", endDate: "2026-12-10", asOfDate: "2026-12-10" });
  assert.deepEqual(failed, { status: "unavailable", reason: "Market data is temporarily unavailable." });

  const outOfRange = await ingestDailyBars({ provider: { providerId: "synthetic-provider", async fetchDailyBars() { return { ...source, bars: [{ ...bars[0], tradingDate: "2026-11-30" }] }; } },
    license, purpose: "user_display", instrumentIds: ["test-id"], startDate: "2026-12-01", endDate: "2026-12-10", asOfDate: "2026-12-10" });
  assert.equal(outOfRange.status, "unavailable");
});

test("ingestion blocks historical bars outside the licensed backfill period", async () => {
  const result = await ingestDailyBars({ provider: { providerId: "synthetic-provider", async fetchDailyBars() { return { ...source, bars }; } },
    license: { ...license, historicalDataFrom: "2026-12-10" }, purpose: "user_display", instrumentIds: ["test-id"],
    startDate: "2026-12-01", endDate: "2026-12-10", asOfDate: "2026-12-10" });
  assert.equal(result.status, "blocked");
});
