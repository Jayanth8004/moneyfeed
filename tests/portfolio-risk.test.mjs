import test from "node:test";
import assert from "node:assert/strict";
import { calculatePortfolioRisk } from "../src/quant/portfolio-risk.ts";

function bar(instrumentId, day, close, overrides = {}) {
  const tradingDate = `2025-01-0${day}`;
  return {
    providerInstrumentId: instrumentId, tradingDate,
    open: String(close), high: String(close), low: String(close), close: String(close),
    volume: "1000", currency: "INR", exchange: "NSE", provider: "test-provider",
    sourceAgreementId: "TEST-ONLY-AGREEMENT", sourceVersion: "test-v1",
    retrievedAt: `${tradingDate}T16:00:00Z`, adjustmentBasis: "total_return", ...overrides,
  };
}

const first = [bar("TEST-ONLY-A", 1, 100), bar("TEST-ONLY-A", 2, 110), bar("TEST-ONLY-A", 3, 99), bar("TEST-ONLY-A", 4, 99)];
const second = [bar("TEST-ONLY-B", 1, 100), bar("TEST-ONLY-B", 2, 100), bar("TEST-ONLY-B", 3, 110), bar("TEST-ONLY-B", 4, 110)];
const request = (a = first, b = second) => ({
  cutoff: "2025-01-05T09:00:00Z", returnSessions: 3,
  holdings: [{ instrumentId: "TEST-ONLY-A", weight: 0.5, bars: a },
    { instrumentId: "TEST-ONLY-B", weight: 0.5, bars: b }],
});

test("portfolio risk calculates aligned daily rebalanced returns and labels its assumptions", () => {
  const result = calculatePortfolioRisk(request());
  assert.equal(result.status, "ready");
  assert.equal(result.returnObservations, 3);
  assert.equal(result.adjustmentBasis, "total_return");
  assert.equal(result.annualizationSessions, 252);
  assert.equal(result.concentrationHhi, 0.5);
  assert.equal(result.largestPositionWeight, 0.5);
  assert.ok(Math.abs(result.dailyReturns[0].value - 0.05) < 1e-12);
  assert.ok(Math.abs(result.dailyReturns[1].value - 0) < 1e-12);
  assert.equal(result.dailyReturns[2].value, 0);
  assert.ok(result.annualizedVolatility > 0);
  assert.equal(result.maximumDrawdown, 0);
});

test("a missing holding date, mixed price basis, or unavailable bar blocks all portfolio risk", () => {
  assert.equal(calculatePortfolioRisk(request(first, second.slice(0, 3))).status, "unavailable");
  assert.equal(calculatePortfolioRisk(request(first, [second[0], second[1], second[3], second[3]])).status, "unavailable");
  assert.equal(calculatePortfolioRisk(request(first, [second[0], second[1], second[2], bar("TEST-ONLY-B", 4, 110, { adjustmentBasis: "split_adjusted" })])).status, "unavailable");
  assert.equal(calculatePortfolioRisk(request(first, [second[0], second[1], second[2], bar("TEST-ONLY-B", 4, 110, { retrievedAt: "2025-01-06T00:00:00Z" })])).status, "unavailable");
});

test("invalid weights and future bars cannot alter a published cutoff result", () => {
  const base = calculatePortfolioRisk(request());
  const later = calculatePortfolioRisk(request([...first, bar("TEST-ONLY-A", 5, 999)], second));
  assert.deepEqual(later, base);
  const invalid = request();
  invalid.holdings[1].weight = 0.4;
  assert.equal(calculatePortfolioRisk(invalid).status, "unavailable");
});
