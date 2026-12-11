import assert from "node:assert/strict";
import { test } from "node:test";
import { runPortfolioBacktest } from "../backend/quant/portfolio-backtest.ts";

// Synthetic TEST-ONLY records; not actual NSE history or a real redistribution agreement.
const license = { agreementId: "TEST-ONLY-AGREEMENT", provider: "synthetic-provider",
  exchanges: ["NSE"], permittedFields: ["daily_ohlcv"], displayToUsers: true,
  redistribution: true, historicalResearch: true, modelTraining: false,
  effectiveFrom: "2026-01-01", expiresOn: "2026-12-31", historicalDataFrom: "2026-01-01",
  retentionDays: 365, verifiedBy: "test-reviewer", verifiedAt: "2026-01-01T00:00:00Z" };
const dates = ["2026-01-01", "2026-01-02", "2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08"];
function bars(id, closes) {
  return closes.map((close, index) => ({ providerInstrumentId: id, tradingDate: dates[index],
    open: String(close), high: String(close), low: String(close), close: String(close),
    volume: "100000", currency: "INR", exchange: "NSE", provider: license.provider,
    sourceAgreementId: license.agreementId, sourceVersion: "synthetic-v1",
    retrievedAt: `${dates[index]}T16:00:00Z`, adjustmentBasis: "total_return" }));
}
const first = { instrumentId: "TEST-ONLY-A", bars: bars("TEST-ONLY-A", [90, 100, 110, 121, 115.5, 127.05]) };
const second = { instrumentId: "TEST-ONLY-B", bars: bars("TEST-ONLY-B", [100, 100, 100, 100, 100, 100]) };
const decision = { decidedAt: "2026-01-01T18:00:00Z", evidenceAvailableAt: "2026-01-01T17:00:00Z",
  strategyVersion: "test-baseline-v1", targetWeights: { "TEST-ONLY-A": 1 } };
const request = () => ({ securities: [first], decisions: [decision], license,
  asOf: "2026-01-09T09:00:00Z", initialCapitalRupees: "100000.00",
  tradingCalendar: { dates, sourceId: "TEST-ONLY-CALENDAR", retrievedAt: "2026-01-09T08:00:00Z" },
  transactionCostBps: 10, slippageBps: 5 });

test("backtest buys at next close and deducts explicit costs before subsequent returns", () => {
  const result = runPortfolioBacktest(request());
  assert.equal(result.status, "ready", result.reason);
  if (result.status !== "ready") return;
  assert.equal(result.firstExecutionDate, "2026-01-02");
  assert.equal(result.equityCurve[0].valueRupees, 99850);
  assert.ok(Math.abs(result.finalValueRupees - 126859.425) < 1e-7);
  assert.equal(result.transactionCostsRupees, 100);
  assert.equal(result.slippageRupees, 50);
  assert.equal(result.grossTurnover, 1);
  assert.equal(result.benchmarkTotalReturn, null);
  assert.ok(Number.isFinite(result.cagr));
  assert.ok(Number.isFinite(result.annualizedVolatility));
});

test("rebalance executes later and benchmark is included only with aligned history", () => {
  const secondDecision = { decidedAt: "2026-01-05T18:00:00Z", evidenceAvailableAt: "2026-01-05T17:00:00Z",
    strategyVersion: "test-strategy-v2", targetWeights: { "TEST-ONLY-A": 0, "TEST-ONLY-B": 1 } };
  const input = { ...request(), securities: [first, second], decisions: [
    { ...decision, targetWeights: { "TEST-ONLY-A": 0.5, "TEST-ONLY-B": 0.5 } }, secondDecision,
  ], benchmark: { instrumentId: "TEST-ONLY-INDEX", bars: bars("TEST-ONLY-INDEX", [100, 100, 101, 102, 103, 104]) } };
  const result = runPortfolioBacktest(input);
  assert.equal(result.status, "ready", result.reason);
  if (result.status !== "ready") return;
  assert.deepEqual(result.executions.map((item) => item.executedOn), ["2026-01-02", "2026-01-06"]);
  assert.ok(Math.abs(result.benchmarkTotalReturn - 0.04) < 1e-12);
  assert.ok(result.grossTurnover > 1);
  assert.equal(runPortfolioBacktest({ ...input, benchmark: { ...input.benchmark, bars: input.benchmark.bars.slice(1) } }).status, "unavailable");
});

test("backtest rejects future evidence, omitted holdings, missing bars, and absent rights", () => {
  assert.match(runPortfolioBacktest({ ...request(), license: null }).reason, /rights/);
  assert.match(runPortfolioBacktest({ ...request(), decisions: [{ ...decision, evidenceAvailableAt: "2026-01-02T09:00:00Z" }] }).reason, /evidence timing/);
  assert.match(runPortfolioBacktest({ ...request(), securities: [first, second] }).reason, /every selected security/);
  assert.match(runPortfolioBacktest({ ...request(), securities: [first, { ...second, bars: second.bars.slice(1) }],
    decisions: [{ ...decision, targetWeights: { "TEST-ONLY-A": 0.5, "TEST-ONLY-B": 0.5 } }] }).reason, /align/);
  assert.match(runPortfolioBacktest({ ...request(), securities: [{ ...first, bars: first.bars.slice(1) }] }).reason, /calendar/);
});

test("later data cannot alter an earlier report", () => {
  const base = runPortfolioBacktest(request());
  const future = { ...first.bars[0], tradingDate: "2026-01-12", close: "999999", retrievedAt: "2026-01-12T16:00:00Z" };
  assert.deepEqual(runPortfolioBacktest({ ...request(), securities: [{ ...first, bars: [...first.bars, future] }] }), base);
});

test("decision day is interpreted in India time before next-session execution", () => {
  const result = runPortfolioBacktest({ ...request(), decisions: [{ ...decision,
    decidedAt: "2026-01-01T20:00:00Z", evidenceAvailableAt: "2026-01-01T19:00:00Z" }] });
  assert.equal(result.status, "ready", result.reason);
  if (result.status === "ready") assert.equal(result.firstExecutionDate, "2026-01-05");
});
