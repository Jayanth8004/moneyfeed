import test from "node:test";
import assert from "node:assert/strict";
import { calculateTechnicalFeatures } from "../backend/quant/technical-features.ts";

function bar(index, overrides = {}) {
  const tradingDate = new Date(Date.UTC(2025, 0, 1 + index)).toISOString().slice(0, 10);
  const price = (100 + index).toString();
  return {
    providerInstrumentId: "TEST-ONLY-1", tradingDate,
    open: price, high: price, low: price, close: price, volume: "1000", currency: "INR",
    exchange: "NSE", provider: "test-provider", sourceAgreementId: "TEST-ONLY-AGREEMENT",
    sourceVersion: "test-v1", retrievedAt: `${tradingDate}T16:00:00Z`, adjustmentBasis: "split_adjusted",
    ...overrides,
  };
}

test("features use only bars available before the cutoff, including provider retrieval time", () => {
  const bars = [bar(0), bar(1), bar(2, { close: "999", retrievedAt: "2025-01-09T00:00:00Z" }), bar(3)];
  const result = calculateTechnicalFeatures({ bars, cutoff: "2025-01-03T09:00:00Z", providerInstrumentId: "TEST-ONLY-1" });
  assert.equal(result.status, "ready");
  assert.equal(result.features.observationCount, 2);
  assert.equal(result.features.lastTradingDate, "2025-01-02");
  assert.ok(Math.abs(result.features.dailyReturn - 0.01) < 1e-12);
  assert.equal(result.features.sma20, null);
  assert.equal(result.features.rsi14, null);
});

test("long history computes bounded indicators without later bars changing the earlier result", () => {
  const bars = Array.from({ length: 260 }, (_, index) => bar(index));
  const cutoff = "2025-09-18T08:00:00Z";
  const first = calculateTechnicalFeatures({ bars, cutoff, providerInstrumentId: "TEST-ONLY-1" });
  const later = calculateTechnicalFeatures({ bars: [...bars, bar(260, { close: "9999" })], cutoff, providerInstrumentId: "TEST-ONLY-1" });
  assert.deepEqual(later, first);
  assert.equal(first.status, "ready");
  assert.equal(first.features.observationCount, 260);
  assert.ok(first.features.sma200 > 0);
  assert.equal(first.features.rsi14, 100);
  assert.ok(first.features.macd > 0);
  assert.ok(first.features.macdSignal > 0);
  assert.ok(first.features.annualizedVolatility20 >= 0);
  assert.equal(first.features.distanceFrom52WeekHigh, 0);
  assert.ok(first.features.distanceFrom52WeekLow > 0);
});

test("mixed adjustment bases and duplicate dates are rejected", () => {
  const input = { cutoff: "2025-01-04T00:00:00Z", providerInstrumentId: "TEST-ONLY-1" };
  assert.equal(calculateTechnicalFeatures({ ...input, bars: [bar(0), bar(1, { adjustmentBasis: "unadjusted" })] }).status, "invalid_input");
  assert.equal(calculateTechnicalFeatures({ ...input, bars: [bar(0), bar(0)] }).status, "invalid_input");
});
