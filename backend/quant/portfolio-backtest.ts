import type { DailyBar, MarketDataLicense } from "@backend/market/market-data";
import { checkMarketDataLicense } from "@backend/market/market-data";

export const BACKTEST_VERSION = "next-close-replay-v1";

export type BacktestDecision = {
  decidedAt: string;
  evidenceAvailableAt: string;
  strategyVersion: string;
  targetWeights: Record<string, number>;
};

export type BacktestResult =
  | { status: "ready"; version: typeof BACKTEST_VERSION; currency: "INR";
      executionPolicy: "next-session-close"; adjustmentBasis: "total_return";
      firstTradingDate: string; lastTradingDate: string; firstExecutionDate: string;
      initialCapitalRupees: number; finalValueRupees: number; totalReturn: number;
      cagr: number; maximumDrawdown: number; annualizedVolatility: number;
      sharpeRatio: number | null; annualRiskFreeRate: number | null;
      grossTurnover: number; transactionCostsRupees: number; slippageRupees: number;
      benchmarkTotalReturn: number | null; benchmarkInstrumentId: string | null;
      equityCurve: Array<{ tradingDate: string; valueRupees: number }>;
      executions: Array<{ decidedAt: string; executedOn: string; strategyVersion: string; grossTurnover: number }>;
      limitations: string[] }
  | { status: "unavailable"; reason: string };

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function validTimestamp(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}

function indiaDate(timestamp: string): string {
  return new Date(Date.parse(timestamp) + 330 * 60_000).toISOString().slice(0, 10);
}

function decimalRupees(value: string): number | null {
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function runPortfolioBacktest(input: {
  securities: Array<{ instrumentId: string; bars: DailyBar[] }>;
  decisions: BacktestDecision[];
  license: MarketDataLicense | null;
  asOf: string;
  tradingCalendar: { dates: string[]; sourceId: string; retrievedAt: string };
  initialCapitalRupees: string;
  transactionCostBps: number;
  slippageBps: number;
  annualRiskFreeRate?: number;
  benchmark?: { instrumentId: string; bars: DailyBar[] };
}): BacktestResult {
  const unavailable = (reason: string): BacktestResult => ({ status: "unavailable", reason });
  if (!validTimestamp(input.asOf)) return unavailable("A valid report as-of time is required.");
  const capital = decimalRupees(input.initialCapitalRupees);
  if (capital === null || !Number.isFinite(input.transactionCostBps) || input.transactionCostBps < 0 || input.transactionCostBps > 1_000 ||
      !Number.isFinite(input.slippageBps) || input.slippageBps < 0 || input.slippageBps > 1_000 ||
      (input.annualRiskFreeRate !== undefined && (!Number.isFinite(input.annualRiskFreeRate) || input.annualRiskFreeRate <= -1 || input.annualRiskFreeRate > 1)))
    return unavailable("Capital, transaction-cost, slippage, or risk-free inputs are invalid.");
  const ids = input.securities.map((security) => security.instrumentId);
  if (!ids.length || ids.length > 30 || ids.some((id) => !id.trim()) || new Set(ids).size !== ids.length ||
      !input.decisions.length || input.decisions.length > 1_000)
    return unavailable("Provide distinct securities and at least one allocation decision.");

  const asOfDate = indiaDate(input.asOf);
  for (const purpose of ["user_display", "historical_research"] as const) {
    const right = checkMarketDataLicense(input.license, { purpose, exchange: "NSE", field: "daily_ohlcv", asOf: asOfDate });
    if (!right.allowed) return unavailable(`Market-data rights are unavailable: ${right.reason}`);
  }
  const all = [...input.securities, ...(input.benchmark ? [input.benchmark] : [])];
  if (all.some((security) => !security.instrumentId.trim() || security.bars.some((bar) => bar.providerInstrumentId !== security.instrumentId)))
    return unavailable("Price records contain an unexpected security identity.");
  const series = all.map((security) => security.bars.filter((bar) =>
    validDate(bar.tradingDate) && bar.tradingDate <= asOfDate &&
    validTimestamp(bar.retrievedAt) && Date.parse(bar.retrievedAt) <= Date.parse(input.asOf))
    .sort((a, b) => a.tradingDate.localeCompare(b.tradingDate)));
  if (series.some((bars) => bars.length < 3 || bars.length > 5_000))
    return unavailable("Every selected security needs at least three usable trading sessions.");
  const dates = series[0].map((bar) => bar.tradingDate);
  if (!input.tradingCalendar.sourceId.trim() || !validTimestamp(input.tradingCalendar.retrievedAt) ||
      Date.parse(input.tradingCalendar.retrievedAt) > Date.parse(input.asOf) ||
      input.tradingCalendar.dates.length !== dates.length ||
      input.tradingCalendar.dates.some((date, index) => !validDate(date) || date !== dates[index] ||
        (index > 0 && date <= input.tradingCalendar.dates[index - 1])))
    return unavailable("An aligned, sourced trading calendar is required; missing sessions cannot be inferred.");
  if (input.license!.historicalDataFrom && dates[0] < input.license!.historicalDataFrom)
    return unavailable("The history starts before the licensed backfill period.");
  if (input.license!.retentionDays !== null &&
      (Date.parse(`${asOfDate}T00:00:00Z`) - Date.parse(`${dates[0]}T00:00:00Z`)) / 86_400_000 > input.license!.retentionDays)
    return unavailable("The history exceeds the licensed retention period.");
  if (series.some((bars) => bars.length !== dates.length || bars.some((bar, index) =>
    bar.tradingDate !== dates[index] || (index > 0 && bar.tradingDate <= bars[index - 1].tradingDate) ||
    bar.adjustmentBasis !== "total_return" || bar.currency !== "INR" || bar.exchange !== "NSE" ||
    bar.provider !== input.license?.provider || bar.sourceAgreementId !== input.license?.agreementId || !bar.sourceVersion.trim() ||
    !/^\d{1,12}(?:\.\d{1,6})?$/.test(bar.close) || Number(bar.close) <= 0)))
    return unavailable("Dated total-return prices or licensed provenance do not align across securities.");

  const executionByIndex = new Map<number, BacktestDecision>();
  let previousDecisionTime = -Infinity;
  for (const decision of input.decisions) {
    if (!validTimestamp(decision.decidedAt) || !validTimestamp(decision.evidenceAvailableAt) ||
        Date.parse(decision.decidedAt) <= previousDecisionTime || Date.parse(decision.evidenceAvailableAt) > Date.parse(decision.decidedAt) ||
        Date.parse(decision.decidedAt) > Date.parse(input.asOf) || !decision.strategyVersion.trim())
      return unavailable("Decision order, evidence timing, or strategy version is invalid.");
    previousDecisionTime = Date.parse(decision.decidedAt);
    const targetIds = Object.keys(decision.targetWeights);
    if (targetIds.length !== ids.length || targetIds.some((id) => !ids.includes(id)) ||
        Object.values(decision.targetWeights).some((weight) => !Number.isFinite(weight) || weight < 0 || weight > 1) ||
        Math.abs(Object.values(decision.targetWeights).reduce((sum, weight) => sum + weight, 0) - 1) > 1e-9)
      return unavailable("Every decision must assign finite long-only weights to every selected security and sum to one.");
    const executionIndex = dates.findIndex((date) => date > indiaDate(decision.decidedAt));
    if (executionIndex < 0 || executionIndex >= dates.length - 2 || executionByIndex.has(executionIndex))
      return unavailable("Each decision needs a distinct next-session execution and two later valuation sessions.");
    executionByIndex.set(executionIndex, decision);
  }

  const firstExecutionIndex = Math.min(...executionByIndex.keys());
  let value = capital;
  let weights = ids.map(() => 0);
  const curve: Array<{ tradingDate: string; valueRupees: number }> = [];
  const executions: Array<{ decidedAt: string; executedOn: string; strategyVersion: string; grossTurnover: number }> = [];
  let totalGrossTurnover = 0;
  let totalTransactionCost = 0;
  let totalSlippage = 0;
  for (let day = firstExecutionIndex; day < dates.length; day++) {
    if (day > firstExecutionIndex) {
      const gross = weights.map((weight, index) => weight * Number(series[index][day].close) / Number(series[index][day - 1].close));
      const multiplier = gross.reduce((sum, component) => sum + component, 0);
      if (!Number.isFinite(multiplier) || multiplier <= 0) return unavailable("Simulated portfolio value is outside the supported range.");
      value *= multiplier;
      weights = gross.map((component) => component / multiplier);
    }
    const decision = executionByIndex.get(day);
    if (decision) {
      const target = ids.map((id) => decision.targetWeights[id]);
      const grossTurnover = target.reduce((sum, weight, index) => sum + Math.abs(weight - weights[index]), 0);
      const commission = value * grossTurnover * input.transactionCostBps / 10_000;
      const slippage = value * grossTurnover * input.slippageBps / 10_000;
      totalGrossTurnover += grossTurnover;
      totalTransactionCost += commission;
      totalSlippage += slippage;
      value -= commission + slippage;
      if (!Number.isFinite(value) || value <= 0) return unavailable("Declared trading costs exhaust the portfolio.");
      weights = target;
      executions.push({ decidedAt: decision.decidedAt, executedOn: dates[day], strategyVersion: decision.strategyVersion, grossTurnover });
    }
    if (!Number.isFinite(value) || value <= 0) return unavailable("Simulated portfolio value is outside the supported range.");
    curve.push({ tradingDate: dates[day], valueRupees: value });
  }
  const dailyReturns = curve.slice(1).map((item, index) => item.valueRupees / curve[index].valueRupees - 1);
  const average = dailyReturns.reduce((sum, item) => sum + item, 0) / dailyReturns.length;
  const sampleVariance = dailyReturns.reduce((sum, item) => sum + (item - average) ** 2, 0) / (dailyReturns.length - 1);
  let peak = capital;
  let maximumDrawdown = 0;
  for (const point of curve) { peak = Math.max(peak, point.valueRupees); maximumDrawdown = Math.min(maximumDrawdown, point.valueRupees / peak - 1); }
  const annualizedVolatility = Math.sqrt(sampleVariance * 252);
  const riskFreeDaily = input.annualRiskFreeRate === undefined ? null : (1 + input.annualRiskFreeRate) ** (1 / 252) - 1;
  const sharpeRatio = riskFreeDaily === null || annualizedVolatility === 0 ? null : (average - riskFreeDaily) * 252 / annualizedVolatility;
  const totalReturn = value / capital - 1;
  const cagr = (value / capital) ** (252 / (dates.length - 1 - firstExecutionIndex)) - 1;
  const benchmarkBars = input.benchmark ? series.at(-1)! : null;
  const benchmarkTotalReturn = benchmarkBars ? Number(benchmarkBars.at(-1)!.close) / Number(benchmarkBars[firstExecutionIndex].close) - 1 : null;
  if ([value, totalReturn, cagr, maximumDrawdown, annualizedVolatility, totalGrossTurnover,
      totalTransactionCost, totalSlippage, ...(sharpeRatio === null ? [] : [sharpeRatio]),
      ...(benchmarkTotalReturn === null ? [] : [benchmarkTotalReturn])].some((item) => !Number.isFinite(item)))
    return unavailable("Backtest arithmetic is outside the supported range.");
  return { status: "ready", version: BACKTEST_VERSION, currency: "INR", executionPolicy: "next-session-close",
    adjustmentBasis: "total_return", firstTradingDate: dates[0], lastTradingDate: dates.at(-1)!,
    firstExecutionDate: dates[firstExecutionIndex], initialCapitalRupees: capital, finalValueRupees: value,
    totalReturn, cagr, maximumDrawdown, annualizedVolatility, sharpeRatio,
    annualRiskFreeRate: input.annualRiskFreeRate ?? null, grossTurnover: totalGrossTurnover,
    transactionCostsRupees: totalTransactionCost, slippageRupees: totalSlippage,
    benchmarkTotalReturn, benchmarkInstrumentId: input.benchmark?.instrumentId ?? null,
    equityCurve: curve, executions,
    limitations: [
      "Decisions execute at the next trading-session close; this replay cannot prove the upstream strategy did not use future information.",
      "Total-return adjusted closes approximate distributions but do not validate corporate-action quality or executable share prices.",
      "Commission and slippage are fixed basis-point assumptions on gross traded notional; taxes, market impact, and partial fills are omitted.",
      "CAGR and volatility use 252 sessions per year; benchmark return excludes trading costs.",
    ] };
}
