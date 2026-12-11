import type { DailyBar, MarketDataLicense } from "@backend/market/market-data";
import { checkMarketDataLicense } from "@backend/market/market-data";

export const PORTFOLIO_OPTIMIZER_VERSION = "mean-variance-grid-v1";

export type OptimizerCandidate = {
  instrumentId: string;
  sector: string;
  bars: DailyBar[];
};

export type OptimizationResult =
  | { status: "ready"; version: typeof PORTFOLIO_OPTIMIZER_VERSION; cutoff: string;
      firstTradingDate: string; lastTradingDate: string; returnObservations: number;
      adjustmentBasis: "total_return"; currency: "INR"; riskPreference: "conservative" | "moderate" | "aggressive";
      horizonYears: 1 | 3 | 5; objective: "shrunk-historical-mean-minus-variance-and-downside";
      annualizationSessions: 252; gridStep: 0.01; expectedAnnualReturn: number;
      annualizedVolatility: number; annualizedDownsideDeviation: number;
      sectorWeights: Array<{ sector: string; weight: number }>;
      allocations: Array<{ instrumentId: string; sector: string; weight: number; medianDailyVolumeShares: number }>;
      limitations: string[] }
  | { status: "unavailable"; reason: string };

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function covariance(first: number[], second: number[]): number {
  const a = first.reduce((sum, value) => sum + value, 0) / first.length;
  const b = second.reduce((sum, value) => sum + value, 0) / second.length;
  return first.reduce((sum, value, index) => sum + (value - a) * (second[index] - b), 0) / (first.length - 1);
}

export function optimizePortfolio(input: {
  candidates: OptimizerCandidate[];
  license: MarketDataLicense | null;
  cutoff: string;
  returnSessions: number;
  riskPreference: "conservative" | "moderate" | "aggressive";
  horizonYears: 1 | 3 | 5;
  maxStockWeight: number;
  maxSectorWeight: number;
  maxHoldings: number;
  minMedianDailyVolumeShares: number;
}): OptimizationResult {
  const unavailable = (reason: string): OptimizationResult => ({ status: "unavailable", reason });
  if (!/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(input.cutoff) || !Number.isFinite(Date.parse(input.cutoff)))
    return unavailable("A valid evidence cutoff is required.");
  if (!Number.isInteger(input.returnSessions) || input.returnSessions < 60 || input.returnSessions > 252 ||
      ![1, 3, 5].includes(input.horizonYears) || !["conservative", "moderate", "aggressive"].includes(input.riskPreference))
    return unavailable("The return window, horizon, or risk preference is unsupported.");
  if (!Number.isFinite(input.maxStockWeight) || input.maxStockWeight <= 0 || input.maxStockWeight > 1 ||
      !Number.isFinite(input.maxSectorWeight) || input.maxSectorWeight <= 0 || input.maxSectorWeight > 1 ||
      !Number.isInteger(input.maxHoldings) || input.maxHoldings < 2 || input.maxHoldings > 8 ||
      !Number.isFinite(input.minMedianDailyVolumeShares) || input.minMedianDailyVolumeShares < 0)
    return unavailable("Allocation or liquidity constraints are invalid.");
  if (input.candidates.length < 2 || input.candidates.length > input.maxHoldings ||
      new Set(input.candidates.map((candidate) => candidate.instrumentId)).size !== input.candidates.length ||
      input.candidates.some((candidate) => !candidate.instrumentId.trim() || !candidate.sector.trim() || candidate.sector.length > 80))
    return unavailable("Provide 2–8 distinct, fully classified securities within the holding limit.");
  if (input.candidates.some((candidate) => candidate.bars.some((bar) => bar.providerInstrumentId !== candidate.instrumentId)))
    return unavailable("A selected security has price records for another instrument.");

  const asOf = input.cutoff.slice(0, 10);
  for (const purpose of ["user_display", "historical_research"] as const) {
    const right = checkMarketDataLicense(input.license, { purpose, exchange: "NSE", field: "daily_ohlcv", asOf });
    if (!right.allowed) return unavailable(`Market-data rights are unavailable: ${right.reason}`);
  }

  const series = input.candidates.map((candidate) => candidate.bars.filter((bar) =>
    bar.providerInstrumentId === candidate.instrumentId && bar.tradingDate < asOf &&
    Number.isFinite(Date.parse(bar.retrievedAt)) && Date.parse(bar.retrievedAt) <= Date.parse(input.cutoff))
    .sort((a, b) => a.tradingDate.localeCompare(b.tradingDate)).slice(-(input.returnSessions + 1)));
  if (series.some((bars) => bars.length !== input.returnSessions + 1))
    return unavailable("Every selected security needs the complete historical window available by the cutoff.");
  const dates = series[0].map((bar) => bar.tradingDate);
  if (input.license!.historicalDataFrom && dates[0] < input.license!.historicalDataFrom)
    return unavailable("The historical window starts before the licensed backfill period.");
  if (input.license!.retentionDays !== null &&
      (Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${dates[0]}T00:00:00Z`)) / 86_400_000 > input.license!.retentionDays)
    return unavailable("The historical window exceeds the licensed retention period.");
  if (series.some((bars) => bars.some((bar, index) =>
    bar.tradingDate !== dates[index] || (index > 0 && bar.tradingDate <= bars[index - 1].tradingDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(bar.tradingDate) || !Number.isFinite(Date.parse(`${bar.tradingDate}T00:00:00Z`)) ||
    bar.adjustmentBasis !== "total_return" || bar.exchange !== "NSE" || bar.currency !== "INR" ||
    bar.sourceAgreementId !== input.license?.agreementId || bar.provider !== input.license.provider ||
    !bar.sourceVersion.trim() ||
    ![bar.open, bar.high, bar.low, bar.close].every((value) => /^\d{1,12}(?:\.\d{1,6})?$/.test(value)) ||
    Number(bar.low) <= 0 || Number(bar.high) < Math.max(Number(bar.open), Number(bar.close)) ||
    Number(bar.low) > Math.min(Number(bar.open), Number(bar.close)) ||
    !/^\d+$/.test(bar.volume) || !Number.isFinite(Number(bar.volume)) || Number(bar.volume) < 0)))
    return unavailable("Price dates, total-return basis, currency, volume, or licensed provenance do not align.");

  const returns = series.map((bars) => bars.slice(1).map((bar, index) => Number(bar.close) / Number(bars[index].close) - 1));
  if (returns.some((values) => values.some((value) => !Number.isFinite(value) || value <= -1)))
    return unavailable("Historical return arithmetic is outside the supported range.");
  const medianVolume = series.map((bars) => median(bars.slice(1).map((bar) => Number(bar.volume))));
  if (medianVolume.some((value) => !Number.isFinite(value) || value < input.minMedianDailyVolumeShares))
    return unavailable("At least one selected security fails the declared median daily share-volume limit.");

  const n = input.candidates.length;
  const covarianceMatrix = returns.map((first) => returns.map((second) => covariance(first, second) * 252));
  const historicalMeans = returns.map((values) => values.reduce((sum, value) => sum + value, 0) / values.length * 252);
  const grandMean = historicalMeans.reduce((sum, value) => sum + value, 0) / n;
  const expected = historicalMeans.map((value) => grandMean + 0.25 * (value - grandMean));
  if ([...expected, ...covarianceMatrix.flat()].some((value) => !Number.isFinite(value)))
    return unavailable("Expected-return or covariance arithmetic is outside the supported range.");

  const stockCap = Math.floor((input.maxStockWeight + 1e-12) * 100);
  const sectorCap = Math.floor((input.maxSectorWeight + 1e-12) * 100);
  const units = new Array<number>(n).fill(0);
  const sectors = input.candidates.map((candidate) => candidate.sector);
  const sectorUnits = new Map<string, number>();
  for (let unit = 0; unit < 100; unit++) {
    const eligible = units.map((count, index) => index).filter((index) =>
      units[index] < stockCap && (sectorUnits.get(sectors[index]) ?? 0) < sectorCap);
    if (!eligible.length) return unavailable("The stock and sector caps cannot form a fully invested portfolio on the 1% grid.");
    eligible.sort((a, b) => units[a] - units[b] || a - b);
    const chosen = eligible[0];
    units[chosen]++;
    sectorUnits.set(sectors[chosen], (sectorUnits.get(sectors[chosen]) ?? 0) + 1);
  }

  const riskPenalty = ({ conservative: 20, moderate: 10, aggressive: 5 } as const)[input.riskPreference] / input.horizonYears;
  function downsideVariance(weights: number[]): number {
    return 252 * returns[0].reduce((sum, _, day) => {
      const portfolioReturn = weights.reduce((weighted, weight, index) => weighted + weight * returns[index][day], 0);
      return sum + Math.min(0, portfolioReturn) ** 2;
    }, 0) / input.returnSessions;
  }
  function objective(weights: number[]): number {
    const mean = weights.reduce((sum, weight, index) => sum + weight * expected[index], 0);
    const variance = weights.reduce((sum, weight, i) => sum + weights.reduce((inner, other, j) => inner + weight * other * covarianceMatrix[i][j], 0), 0);
    return mean - riskPenalty * (variance + 0.5 * downsideVariance(weights));
  }
  for (let pass = 0; pass < 10_000; pass++) {
    const current = objective(units.map((value) => value / 100));
    let best = current + 1e-12;
    let move: [number, number] | null = null;
    for (let from = 0; from < n; from++) for (let to = 0; to < n; to++) {
      if (from === to || units[from] === 0 || units[to] >= stockCap ||
          (sectors[from] !== sectors[to] && (sectorUnits.get(sectors[to]) ?? 0) >= sectorCap)) continue;
      units[from]--; units[to]++;
      const score = objective(units.map((value) => value / 100));
      units[from]++; units[to]--;
      if (score > best) { best = score; move = [from, to]; }
    }
    if (!move) break;
    units[move[0]]--; units[move[1]]++;
    if (sectors[move[0]] !== sectors[move[1]]) {
      sectorUnits.set(sectors[move[0]], sectorUnits.get(sectors[move[0]])! - 1);
      sectorUnits.set(sectors[move[1]], sectorUnits.get(sectors[move[1]])! + 1);
    }
    if (pass === 9_999) return unavailable("The optimizer did not converge.");
  }
  const weights = units.map((value) => value / 100);
  const expectedAnnualReturn = weights.reduce((sum, weight, index) => sum + weight * expected[index], 0);
  const variance = weights.reduce((sum, weight, i) => sum + weights.reduce((inner, other, j) => inner + weight * other * covarianceMatrix[i][j], 0), 0);
  const downside = downsideVariance(weights);
  if (!Number.isFinite(variance) || variance < -1e-10 || !Number.isFinite(downside) || !Number.isFinite(expectedAnnualReturn))
    return unavailable("The allocation arithmetic is outside the supported range.");
  return {
    status: "ready", version: PORTFOLIO_OPTIMIZER_VERSION, cutoff: input.cutoff,
    firstTradingDate: dates[0], lastTradingDate: dates.at(-1)!, returnObservations: input.returnSessions,
    adjustmentBasis: "total_return", currency: "INR", riskPreference: input.riskPreference,
    horizonYears: input.horizonYears, objective: "shrunk-historical-mean-minus-variance-and-downside",
    annualizationSessions: 252, gridStep: 0.01, expectedAnnualReturn,
    annualizedVolatility: Math.sqrt(Math.max(0, variance)),
    annualizedDownsideDeviation: Math.sqrt(downside),
    sectorWeights: Array.from(sectorUnits, ([sector, count]) => ({ sector, weight: count / 100 }))
      .sort((a, b) => b.weight - a.weight || a.sector.localeCompare(b.sector)),
    allocations: input.candidates.map((candidate, index) => ({ instrumentId: candidate.instrumentId,
      sector: candidate.sector, weight: weights[index], medianDailyVolumeShares: medianVolume[index] })),
    limitations: [
      "Historical sample means are shrunk 75% toward the cross-sectional mean; they are uncertain forecasts, not guaranteed returns.",
      "Weights are a deterministic 1% grid local optimum for a return, variance, and downside-risk objective; this is not a global-optimality certificate.",
      "Trading costs, taxes, future liquidity, and corporate-action quality are not modeled here.",
    ],
  };
}
