import assert from "node:assert/strict";
import { test } from "node:test";
import { buildProviderLicense } from "../backend/market/live-provider.ts";
import { runPortfolioQuantAnalysis } from "../backend/quant/portfolio-analysis-service.ts";

function syntheticSeries(symbol, sector, base, drift, asOfDate) {
  const license = buildProviderLicense({ provider: "yahoo_demo" }, asOfDate);
  const bars = [];
  const start = Date.parse("2026-04-01T00:00:00.000Z");
  let price = base;
  for (let i = 0; i < 140; i++) {
    const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    price = price * (1 + drift + ((i % 5) - 2) * 0.002);
    bars.push({
      providerInstrumentId: symbol,
      tradingDate: date,
      open: price.toFixed(2),
      high: (price * 1.01).toFixed(2),
      low: (price * 0.99).toFixed(2),
      close: price.toFixed(2),
      volume: "250000",
      currency: "INR",
      exchange: "NSE",
      provider: "yahoo_demo",
      sourceAgreementId: license.agreementId,
      sourceVersion: "test-v1",
      retrievedAt: "2026-12-10T10:00:00.000Z",
      adjustmentBasis: "total_return",
    });
  }
  return {
    quote: {
      symbol,
      companyName: `${symbol} Ltd`,
      exchange: "NSE",
      currency: "INR",
      sector,
      industry: sector,
      price,
      previousClose: price * 0.99,
      change: price * 0.01,
      changePercent: 1,
      open: price * 0.995,
      dayHigh: price * 1.01,
      dayLow: price * 0.99,
      volume: 250000,
      fiftyTwoWeekHigh: price * 1.1,
      fiftyTwoWeekLow: price * 0.8,
      marketState: "CLOSED",
      marketTime: null,
      retrievedAt: "2026-12-10T10:00:00.000Z",
      provider: "yahoo_demo",
      sourceAgreementId: license.agreementId,
      isDemoMode: true,
    },
    bars,
    license,
  };
}

test("portfolio quant analysis computes aligned risk, optimization weights, and out-of-sample backtest", async () => {
  const map = {
    RELIANCE: syntheticSeries("RELIANCE", "Energy", 1200, 0.0008, "2026-12-11"),
    TCS: syntheticSeries("TCS", "Technology", 3800, 0.0005, "2026-12-11"),
    HDFCBANK: syntheticSeries("HDFCBANK", "Financial Services", 1600, 0.0006, "2026-12-11"),
  };

  const result = await runPortfolioQuantAnalysis(
    {
      symbols: ["RELIANCE", "TCS", "HDFCBANK"],
      riskPreference: "moderate",
      horizonYears: 3,
      maxStockWeight: 0.5,
      maxSectorWeight: 0.6,
      minMedianDailyVolumeShares: 10000,
      returnSessions: 80,
    },
    {
      config: { provider: "yahoo_demo" },
      fetchHistory: async (sym) => map[sym],
      now: () => new Date("2026-12-11T10:00:00.000Z"),
    },
  );

  assert.equal(result.status, "ready");
  if (result.status !== "ready") return;
  assert.equal(result.currentRisk.status, "ready");
  assert.equal(result.optimization.status, "ready");
  if (result.optimization.status === "ready") {
    const sum = result.optimization.allocations.reduce((s, a) => s + a.weight, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9);
    assert.ok(result.optimization.allocations.every((a) => a.weight <= 0.5 + 1e-9));
  }
  assert.equal(result.backtest.status, "ready");
});

test("portfolio quant analysis rejects fewer than 2 securities", async () => {
  const result = await runPortfolioQuantAnalysis(
    {
      symbols: ["RELIANCE"],
      riskPreference: "moderate",
      horizonYears: 3,
      maxStockWeight: 0.5,
      maxSectorWeight: 0.6,
      minMedianDailyVolumeShares: 10000,
      returnSessions: 60,
    },
    {
      config: { provider: "yahoo_demo" },
      fetchHistory: async () => {
        throw new Error("Should not fetch");
      },
    },
  );
  assert.equal(result.status, "unavailable");
});
