import type { DailyBar } from "@/market/market-data";

export const PORTFOLIO_RISK_VERSION = "daily-price-risk-v1";

export type RiskHolding = {
  instrumentId: string;
  weight: number;
  bars: DailyBar[];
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
      maximumDrawdown: number;
      largestPositionWeight: number;
      concentrationHhi: number;
      dailyReturns: Array<{ tradingDate: string; value: number }>;
    }
  | { status: "unavailable"; reason: string };

function volatility(returns: number[]): number {
  const average = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const sampleVariance = returns.reduce((sum, value) => sum + (value - average) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(sampleVariance * 252);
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
}): PortfolioRiskResult {
  const sessions = input.returnSessions ?? 60;
  if (!validCutoff(input.cutoff) || !Number.isInteger(sessions) || sessions < 2 || sessions > 252) {
    return { status: "unavailable", reason: "The cutoff or return window is invalid." };
  }
  if (!input.holdings.length || input.holdings.some((holding) =>
    !holding.instrumentId.trim() || !Number.isFinite(holding.weight) || holding.weight <= 0 || holding.weight > 1) ||
    new Set(input.holdings.map((holding) => holding.instrumentId)).size !== input.holdings.length ||
    Math.abs(input.holdings.reduce((sum, holding) => sum + holding.weight, 0) - 1) > 1e-9) {
    return { status: "unavailable", reason: "Portfolio weights must be finite, positive, unique, and sum to one." };
  }

  const series = input.holdings.map((holding) => holding.bars.filter((bar) =>
    bar.providerInstrumentId === holding.instrumentId &&
    /^\d{4}-\d{2}-\d{2}$/.test(bar.tradingDate) &&
    bar.tradingDate < input.cutoff.slice(0, 10) &&
    Number.isFinite(Date.parse(bar.retrievedAt)) && Date.parse(bar.retrievedAt) <= Date.parse(input.cutoff))
    .sort((a, b) => a.tradingDate.localeCompare(b.tradingDate)).slice(-(sessions + 1)));
  if (series.some((bars) => bars.length !== sessions + 1)) {
    return { status: "unavailable", reason: "Every holding needs the full return window." };
  }
  const reference = series[0];
  const basis = reference[0].adjustmentBasis;
  const dates = reference.map((bar) => bar.tradingDate);
  if (series.some((bars) => bars.some((bar, index) =>
    bar.tradingDate !== dates[index] || (index > 0 && bar.tradingDate <= bars[index - 1].tradingDate) ||
    bar.adjustmentBasis !== basis || bar.currency !== "INR" ||
    !bar.sourceAgreementId.trim() || !bar.provider.trim() ||
    !Number.isFinite(Number(bar.close)) || Number(bar.close) <= 0))) {
    return { status: "unavailable", reason: "Price dates, currency, adjustment basis, or provenance do not align." };
  }

  const dailyReturns = dates.slice(1).map((tradingDate, index) => ({
    tradingDate,
    value: series.reduce((sum, bars, holdingIndex) =>
      sum + input.holdings[holdingIndex].weight * (Number(bars[index + 1].close) / Number(bars[index].close) - 1), 0),
  }));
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
    annualizedVolatility: volatility(dailyReturns.map((item) => item.value)),
    maximumDrawdown: maximumDrawdown(dailyReturns.map((item) => item.value)),
    largestPositionWeight: Math.max(...input.holdings.map((holding) => holding.weight)),
    concentrationHhi: input.holdings.reduce((sum, holding) => sum + holding.weight ** 2, 0),
    dailyReturns,
  };
}
