import test from "node:test";
import assert from "node:assert/strict";
import { calculatePortfolioRisk } from "../backend/quant/portfolio-risk.ts";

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
  assert.equal(result.annualizedDownsideDeviation, 0);
  assert.equal(result.sectorWeights, null);
  assert.equal(result.sharpeRatio, null);
  assert.equal(result.beta, null);
});

test("risk uses observed downside returns, declared sectors, risk-free rate, and aligned benchmark", () => {
  const benchmark = [bar("TEST-ONLY-INDEX", 1, 100), bar("TEST-ONLY-INDEX", 2, 110),
    bar("TEST-ONLY-INDEX", 3, 99), bar("TEST-ONLY-INDEX", 4, 108.9)];
  const input = request();
  input.holdings[0].sector = "Energy";
  input.holdings[1].sector = "Energy";
  input.annualRiskFreeRate = 0.05;
  input.benchmark = { instrumentId: "TEST-ONLY-INDEX", bars: benchmark };
  const result = calculatePortfolioRisk(input);
  assert.equal(result.status, "ready");
  assert.deepEqual(result.sectorWeights, [{ sector: "Energy", weight: 1 }]);
  assert.equal(result.largestSectorWeight, 1);
  assert.equal(result.annualRiskFreeRate, 0.05);
  assert.equal(result.benchmarkInstrumentId, "TEST-ONLY-INDEX");
  assert.ok(Number.isFinite(result.sharpeRatio));
  assert.ok(Number.isFinite(result.beta));
  assert.ok(Math.abs(result.benchmarkCorrelation) <= 1 + 1e-12);

  const falling = request([bar("TEST-ONLY-A", 1, 100), bar("TEST-ONLY-A", 2, 90),
    bar("TEST-ONLY-A", 3, 81), bar("TEST-ONLY-A", 4, 72.9)], second);
  const fallingRisk = calculatePortfolioRisk(falling);
  assert.equal(fallingRisk.status, "ready");
  assert.ok(fallingRisk.annualizedDownsideDeviation > 0);
  assert.ok(fallingRisk.maximumDrawdown < 0);
});

test("benchmark measures abstain when benchmark history is missing or constant", () => {
  const input = request();
  input.benchmark = { instrumentId: "TEST-ONLY-INDEX", bars: [bar("TEST-ONLY-INDEX", 1, 100)] };
  assert.equal(calculatePortfolioRisk(input).status, "unavailable");
  input.benchmark.bars = [1, 2, 3, 4].map((day) => bar("TEST-ONLY-INDEX", day, 100));
  const flat = calculatePortfolioRisk(input);
  assert.equal(flat.status, "ready");
  assert.equal(flat.beta, null);
  assert.equal(flat.benchmarkCorrelation, null);
  input.benchmark.bars[3] = bar("TEST-ONLY-INDEX", 4, 110, { retrievedAt: "2025-01-06T00:00:00Z" });
  assert.equal(calculatePortfolioRisk(input).status, "unavailable");
  input.annualRiskFreeRate = Number.NaN;
  assert.equal(calculatePortfolioRisk(input).status, "unavailable");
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
