import type { DailyBar } from "@backend/market/market-data";

export const PORTFOLIO_RISK_VERSION = "daily-price-risk-v2";

export type RiskHolding = {
  instrumentId: string;
  weight: number;
  bars: DailyBar[];
  sector?: string;
};

export type PortfolioRiskResult =
  | {
      status: "ready";
      version: typeof PORTFOLIO_RISK_VERSION;
      cutoff: string;
      firstTradingDate: string;
      lastTradingDate: string;
      returnObservations: number;
      currency: "INR";
      adjustmentBasis: DailyBar["adjustmentBasis"];
      annualizationSessions: 252;
      annualizedVolatility: number;
      annualizedDownsideDeviation: number;
      maximumDrawdown: number;
      largestPositionWeight: number;
      concentrationHhi: number;
      sectorWeights: Array<{ sector: string; weight: number }> | null;
      largestSectorWeight: number | null;
      annualRiskFreeRate: number | null;
      sharpeRatio: number | null;
      benchmarkInstrumentId: string | null;
      benchmarkCorrelation: number | null;
      beta: number | null;
      dailyReturns: Array<{ tradingDate: string; value: number }>;
    }
  | { status: "unavailable"; reason: string };

function volatility(returns: number[]): number {
  const average = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const sampleVariance = returns.reduce((sum, value) => sum + (value - average) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(sampleVariance * 252);
}

function sampleVariance(returns: number[]): number {
  const average = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  return returns.reduce((sum, value) => sum + (value - average) ** 2, 0) / (returns.length - 1);
}

function covariance(first: number[], second: number[]): number {
  const firstAverage = first.reduce((sum, value) => sum + value, 0) / first.length;
  const secondAverage = second.reduce((sum, value) => sum + value, 0) / second.length;
  return first.reduce((sum, value, index) => sum + (value - firstAverage) * (second[index] - secondAverage), 0) / (first.length - 1);
}

function maximumDrawdown(returns: number[]): number {
  let wealth = 1;
  let peak = 1;
  let maximum = 0;
  for (const value of returns) {
    wealth *= 1 + value;
    peak = Math.max(peak, wealth);
    maximum = Math.min(maximum, wealth / peak - 1);
  }
  return maximum;
}

function validCutoff(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}

// Static weights represent a daily rebalanced portfolio. No return, value, or
// risk number is emitted when one holding lacks any of the required sessions.
export function calculatePortfolioRisk(input: {
  holdings: RiskHolding[];
  cutoff: string;
  returnSessions?: number;
  annualRiskFreeRate?: number;
  benchmark?: { instrumentId: string; bars: DailyBar[] };
}): PortfolioRiskResult {
  const sessions = input.returnSessions ?? 60;
  if (!validCutoff(input.cutoff) || !Number.isInteger(sessions) || sessions < 2 || sessions > 252) {
    return { status: "unavailable", reason: "The cutoff or return window is invalid." };
  }
  if (!input.holdings.length || input.holdings.some((holding) =>
    !holding.instrumentId.trim() || !Number.isFinite(holding.weight) || holding.weight <= 0 || holding.weight > 1 ||
    (holding.sector !== undefined && (holding.sector.trim().length < 1 || holding.sector.length > 80))) ||
    new Set(input.holdings.map((holding) => holding.instrumentId)).size !== input.holdings.length ||
    Math.abs(input.holdings.reduce((sum, holding) => sum + holding.weight, 0) - 1) > 1e-9) {
    return { status: "unavailable", reason: "Portfolio weights must be finite, positive, unique, and sum to one." };
  }
  if (input.annualRiskFreeRate !== undefined && (!Number.isFinite(input.annualRiskFreeRate) || input.annualRiskFreeRate <= -1 || input.annualRiskFreeRate > 1)) {
    return { status: "unavailable", reason: "The annual risk-free rate is invalid." };
  }

  function eligibleSeries(instrumentId: string, bars: DailyBar[]) {
    return bars.filter((bar) =>
    bar.providerInstrumentId === instrumentId &&
    /^\d{4}-\d{2}-\d{2}$/.test(bar.tradingDate) &&
    bar.tradingDate < input.cutoff.slice(0, 10) &&
    Number.isFinite(Date.parse(bar.retrievedAt)) && Date.parse(bar.retrievedAt) <= Date.parse(input.cutoff))
    .sort((a, b) => a.tradingDate.localeCompare(b.tradingDate)).slice(-(sessions + 1));
  }
  const series = input.holdings.map((holding) => eligibleSeries(holding.instrumentId, holding.bars));
  if (series.some((bars) => bars.length !== sessions + 1)) {
    return { status: "unavailable", reason: "Every holding needs the full return window." };
  }
  const reference = series[0];
  const basis = reference[0].adjustmentBasis;
  const dates = reference.map((bar) => bar.tradingDate);
  function aligned(bars: DailyBar[]): boolean {
    return bars.length === dates.length && bars.every((bar, index) => !(
      bar.tradingDate !== dates[index] || (index > 0 && bar.tradingDate <= bars[index - 1].tradingDate) ||
      bar.adjustmentBasis !== basis || bar.currency !== "INR" ||
      !bar.sourceAgreementId.trim() || !bar.provider.trim() ||
      !Number.isFinite(Number(bar.close)) || Number(bar.close) <= 0));
  }
  if (series.some((bars) => !aligned(bars))) {
    return { status: "unavailable", reason: "Price dates, currency, adjustment basis, or provenance do not align." };
  }

  let benchmarkBars: DailyBar[] | null = null;
  if (input.benchmark) {
    if (!input.benchmark.instrumentId.trim()) return { status: "unavailable", reason: "Benchmark identity is invalid." };
    benchmarkBars = eligibleSeries(input.benchmark.instrumentId, input.benchmark.bars);
    if (!aligned(benchmarkBars)) return { status: "unavailable", reason: "Benchmark prices do not align with the portfolio window and basis." };
  }

  const dailyReturns = dates.slice(1).map((tradingDate, index) => ({
    tradingDate,
    value: series.reduce((sum, bars, holdingIndex) =>
      sum + input.holdings[holdingIndex].weight * (Number(bars[index + 1].close) / Number(bars[index].close) - 1), 0),
  }));
  const returns = dailyReturns.map((item) => item.value);
  if (returns.some((value) => !Number.isFinite(value) || value <= -1))
    return { status: "unavailable", reason: "Portfolio return arithmetic is outside the supported range." };
  const annualizedVolatility = volatility(returns);
  const annualizedDownsideDeviation = Math.sqrt(returns.reduce((sum, value) => sum + Math.min(0, value) ** 2, 0) / returns.length * 252);
  const drawdown = maximumDrawdown(returns);
  if (![annualizedVolatility, annualizedDownsideDeviation, drawdown].every(Number.isFinite))
    return { status: "unavailable", reason: "Portfolio risk arithmetic is outside the supported range." };
  const sectors = input.holdings.every((holding) => holding.sector !== undefined)
    ? Array.from(input.holdings.reduce((map, holding) => map.set(holding.sector!, (map.get(holding.sector!) ?? 0) + holding.weight), new Map<string, number>()))
      .map(([sector, weight]) => ({ sector, weight })).sort((a, b) => b.weight - a.weight || a.sector.localeCompare(b.sector))
    : null;
  const riskFreeDaily = input.annualRiskFreeRate === undefined ? null : (1 + input.annualRiskFreeRate) ** (1 / 252) - 1;
  const sharpeRatio = riskFreeDaily === null || annualizedVolatility === 0 ? null
    : (returns.reduce((sum, value) => sum + value, 0) / returns.length - riskFreeDaily) * 252 / annualizedVolatility;
  const benchmarkReturns = benchmarkBars?.slice(1).map((bar, index) => Number(bar.close) / Number(benchmarkBars![index].close) - 1) ?? null;
  if (benchmarkReturns?.some((value) => !Number.isFinite(value) || value <= -1))
    return { status: "unavailable", reason: "Benchmark return arithmetic is outside the supported range." };
  const benchmarkVariance = benchmarkReturns ? sampleVariance(benchmarkReturns) : null;
  const portfolioVariance = sampleVariance(returns);
  const coMovement = benchmarkReturns ? covariance(returns, benchmarkReturns) : null;
  const beta = benchmarkVariance && benchmarkVariance > 0 && coMovement !== null ? coMovement / benchmarkVariance : null;
  const benchmarkCorrelation = benchmarkVariance && benchmarkVariance > 0 && portfolioVariance > 0 && coMovement !== null
    ? Math.max(-1, Math.min(1, coMovement / Math.sqrt(portfolioVariance * benchmarkVariance))) : null;
  if ([sharpeRatio, beta, benchmarkCorrelation].some((value) => value !== null && !Number.isFinite(value)))
    return { status: "unavailable", reason: "Benchmark or risk-free arithmetic is outside the supported range." };
  return {
    status: "ready",
    version: PORTFOLIO_RISK_VERSION,
    cutoff: input.cutoff,
    firstTradingDate: dates[0],
    lastTradingDate: dates.at(-1)!,
    returnObservations: sessions,
    currency: "INR",
    adjustmentBasis: basis,
    annualizationSessions: 252,
    annualizedVolatility,
    annualizedDownsideDeviation,
    maximumDrawdown: drawdown,
    largestPositionWeight: Math.max(...input.holdings.map((holding) => holding.weight)),
    concentrationHhi: input.holdings.reduce((sum, holding) => sum + holding.weight ** 2, 0),
    sectorWeights: sectors,
    largestSectorWeight: sectors?.[0]?.weight ?? null,
    annualRiskFreeRate: input.annualRiskFreeRate ?? null,
    sharpeRatio,
    benchmarkInstrumentId: input.benchmark?.instrumentId ?? null,
    benchmarkCorrelation,
    beta,
    dailyReturns,
  };
}
