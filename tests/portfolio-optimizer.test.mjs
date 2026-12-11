import assert from "node:assert/strict";
import { test } from "node:test";
import { optimizePortfolio } from "../backend/quant/portfolio-optimizer.ts";

// Synthetic TEST-ONLY prices and rights. These are not NSE observations or a real license.
const license = {
  agreementId: "TEST-ONLY-AGREEMENT", provider: "synthetic-provider", exchanges: ["NSE"],
  permittedFields: ["daily_ohlcv"], displayToUsers: true, redistribution: true,
  historicalResearch: true, modelTraining: false, effectiveFrom: "2026-01-01",
  expiresOn: "2026-12-31", historicalDataFrom: "2026-01-01", retentionDays: 365,
  verifiedBy: "test-reviewer", verifiedAt: "2026-01-01T00:00:00Z",
};

function dates(count) {
  const dates = [];
  const date = new Date("2026-07-01T00:00:00Z");
  while (dates.length < count) {
    if (date.getUTCDay() !== 0 && date.getUTCDay() !== 6) dates.push(date.toISOString().slice(0, 10));
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return dates;
}

const tradingDates = dates(61);
function bars(id, slope, phase = 0) {
  return tradingDates.map((tradingDate, index) => {
    const close = (100 + slope * index + Math.sin(index * 0.6 + phase) * 2).toFixed(4);
    return { providerInstrumentId: id, tradingDate, open: close, high: close,
      low: close, close, volume: "100000", currency: "INR", exchange: "NSE",
      provider: license.provider, sourceAgreementId: license.agreementId,
      sourceVersion: "synthetic-v1", retrievedAt: `${tradingDate}T16:00:00Z`, adjustmentBasis: "total_return" };
  });
}

const candidates = [
  { instrumentId: "TEST-ONLY-A", sector: "Energy", bars: bars("TEST-ONLY-A", 0.2) },
  { instrumentId: "TEST-ONLY-B", sector: "Energy", bars: bars("TEST-ONLY-B", 0.05, 1) },
  { instrumentId: "TEST-ONLY-C", sector: "Finance", bars: bars("TEST-ONLY-C", -0.05, 2) },
];
const request = () => ({ candidates, license, cutoff: "2026-10-01T09:00:00Z",
  returnSessions: 60, riskPreference: "moderate", horizonYears: 3,
  maxStockWeight: 0.5, maxSectorWeight: 0.7, maxHoldings: 5,
  minMedianDailyVolumeShares: 50_000 });

test("optimizer emits finite mathematical weights within stock and sector caps", () => {
  const result = optimizePortfolio(request());
  assert.equal(result.status, "ready", result.reason);
  if (result.status !== "ready") return;
  assert.equal(result.allocations.length, 3);
  assert.equal(result.allocations.reduce((sum, item) => sum + item.weight, 0), 1);
  assert.ok(result.allocations.every((item) => item.weight >= 0 && item.weight <= 0.5));
  assert.ok(result.sectorWeights.every((item) => item.weight <= 0.7));
  assert.ok(Number.isFinite(result.expectedAnnualReturn));
  assert.ok(Number.isFinite(result.annualizedVolatility));
  assert.ok(Number.isFinite(result.annualizedDownsideDeviation));
  assert.equal(result.adjustmentBasis, "total_return");
  assert.equal(result.returnObservations, 60);
});

test("optimizer refuses missing rights, history, liquidity, and infeasible constraints", () => {
  assert.match(optimizePortfolio({ ...request(), license: null }).reason, /rights/);
  assert.match(optimizePortfolio({ ...request(), license: { ...license, redistribution: false } }).reason, /rights/);
  assert.match(optimizePortfolio({ ...request(), candidates: [candidates[0], { ...candidates[1], bars: candidates[1].bars.slice(1) }, candidates[2]] }).reason, /complete historical window/);
  assert.match(optimizePortfolio({ ...request(), minMedianDailyVolumeShares: 1_000_000_000 }).reason, /volume/);
  assert.match(optimizePortfolio({ ...request(), maxStockWeight: 0.3 }).reason, /caps/);
  assert.match(optimizePortfolio({ ...request(), candidates: [candidates[0], { ...candidates[1], bars: candidates[1].bars.map((bar) => ({ ...bar, adjustmentBasis: "split_adjusted" })) }, candidates[2]] }).reason, /basis/);
  assert.match(optimizePortfolio({ ...request(), candidates: [candidates[0], { ...candidates[1], bars: [...candidates[1].bars, candidates[0].bars[0]] }, candidates[2]] }).reason, /another instrument/);
  assert.match(optimizePortfolio({ ...request(), candidates: [candidates[0], { ...candidates[1], bars: candidates[1].bars.map((bar, index) => index === 2 ? { ...bar, high: "1" } : bar) }, candidates[2]] }).reason, /Price dates/);
});

test("later observations cannot change a result at the earlier cutoff", () => {
  const base = optimizePortfolio(request());
  const later = optimizePortfolio({ ...request(), candidates: [
    { ...candidates[0], bars: [...candidates[0].bars, { ...candidates[0].bars[0], tradingDate: "2026-10-02", close: "999999", retrievedAt: "2026-10-02T16:00:00Z" }] },
    candidates[1], candidates[2],
  ] });
  assert.deepEqual(later, base);
});
