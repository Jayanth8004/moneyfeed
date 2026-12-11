import type { DailyBar } from "@backend/market/market-data";

export const TECHNICAL_FEATURE_VERSION = "daily-v1";

export type TechnicalFeatures = {
  version: typeof TECHNICAL_FEATURE_VERSION;
  cutoff: string;
  lastTradingDate: string;
  observationCount: number;
  sourceAgreementId: string;
  adjustmentBasis: DailyBar["adjustmentBasis"];
  dailyReturn: number | null;
  return5: number | null;
  return20: number | null;
  return60: number | null;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  rsi14: number | null;
  macd: number | null;
  macdSignal: number | null;
  annualizedVolatility20: number | null;
  volumeChange: number | null;
  averageVolume20: number | null;
  drawdownFromPeak: number | null;
  distanceFrom52WeekHigh: number | null;
  distanceFrom52WeekLow: number | null;
};

export type FeatureResult =
  | { status: "ready"; features: TechnicalFeatures }
  | { status: "insufficient_history" | "invalid_input"; reason: string };

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

function trailingMean(values: number[], window: number): number | null {
  return values.length >= window ? mean(values.slice(-window)) : null;
}

function periodReturn(values: number[], periods: number): number | null {
  return values.length > periods ? values.at(-1)! / values.at(-periods - 1)! - 1 : null;
}

function emaSeries(values: number[], window: number): number[] {
  if (values.length < window) return [];
  const result = [mean(values.slice(0, window))];
  const factor = 2 / (window + 1);
  for (let index = window; index < values.length; index++) {
    result.push(values[index] * factor + result.at(-1)! * (1 - factor));
  }
  return result;
}

function rsi14(closes: number[]): number | null {
  if (closes.length < 15) return null;
  const changes = closes.slice(1).map((close, index) => close - closes[index]);
  const first = changes.slice(0, 14);
  let gain = mean(first.map((change) => Math.max(change, 0)));
  let loss = mean(first.map((change) => Math.max(-change, 0)));
  for (const change of changes.slice(14)) {
    gain = (gain * 13 + Math.max(change, 0)) / 14;
    loss = (loss * 13 + Math.max(-change, 0)) / 14;
  }
  if (gain === 0 && loss === 0) return 50;
  if (loss === 0) return 100;
  return 100 - 100 / (1 + gain / loss);
}

function macd(closes: number[]): { line: number | null; signal: number | null } {
  const fast = emaSeries(closes, 12);
  const slow = emaSeries(closes, 26);
  if (!slow.length) return { line: null, signal: null };
  const lines = slow.map((value, index) => fast[index + 14] - value);
  const signals = emaSeries(lines, 9);
  return { line: lines.at(-1)!, signal: signals.at(-1) ?? null };
}

function volatility20(closes: number[]): number | null {
  if (closes.length < 21) return null;
  const recent = closes.slice(-21);
  const returns = recent.slice(1).map((close, index) => close / recent[index] - 1);
  const average = mean(returns);
  const variance = returns.reduce((sum, value) => sum + (value - average) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(variance * 252);
}

function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

// A daily bar is usable only after its trading date and after the provider's
// retrieval time. This conservative rule excludes same-day incomplete bars.
export function calculateTechnicalFeatures(input: {
  bars: DailyBar[];
  cutoff: string;
  providerInstrumentId: string;
}): FeatureResult {
  const cutoffTime = Date.parse(input.cutoff);
  if (!Number.isFinite(cutoffTime) || !input.cutoff.includes("T") || !input.providerInstrumentId.trim()) {
    return { status: "invalid_input", reason: "A valid cutoff and instrument are required." };
  }
  const bars = input.bars.filter((bar) => bar.providerInstrumentId === input.providerInstrumentId &&
    isDate(bar.tradingDate) && bar.tradingDate < input.cutoff.slice(0, 10) &&
    Number.isFinite(Date.parse(bar.retrievedAt)) && Date.parse(bar.retrievedAt) <= cutoffTime)
    .sort((a, b) => a.tradingDate.localeCompare(b.tradingDate));
  if (bars.length < 2) return { status: "insufficient_history", reason: "At least two available daily bars are required." };
  const first = bars[0];
  if (bars.some((bar, index) =>
    (index > 0 && bar.tradingDate === bars[index - 1].tradingDate) ||
    bar.sourceAgreementId !== first.sourceAgreementId ||
    bar.provider !== first.provider || bar.adjustmentBasis !== first.adjustmentBasis ||
    bar.currency !== "INR" ||
    ![bar.open, bar.high, bar.low, bar.close].every((value) => Number.isFinite(Number(value)) && Number(value) > 0) ||
    !/^\d+$/.test(bar.volume) || !Number.isSafeInteger(Number(bar.volume)))) {
    return { status: "invalid_input", reason: "Bars contain duplicates, inconsistent provenance, or invalid values." };
  }
  const closes = bars.map((bar) => Number(bar.close));
  const highs = bars.map((bar) => Number(bar.high));
  const lows = bars.map((bar) => Number(bar.low));
  const volumes = bars.map((bar) => Number(bar.volume));
  const lastClose = closes.at(-1)!;
  const peak = closes.reduce((maximum, close) => Math.max(maximum, close), 0);
  const recentHighs = highs.length >= 252 ? highs.slice(-252) : null;
  const recentLows = lows.length >= 252 ? lows.slice(-252) : null;
  const macdResult = macd(closes);
  return { status: "ready", features: {
    version: TECHNICAL_FEATURE_VERSION,
    cutoff: input.cutoff,
    lastTradingDate: bars.at(-1)!.tradingDate,
    observationCount: bars.length,
    sourceAgreementId: first.sourceAgreementId,
    adjustmentBasis: first.adjustmentBasis,
    dailyReturn: periodReturn(closes, 1),
    return5: periodReturn(closes, 5),
    return20: periodReturn(closes, 20),
    return60: periodReturn(closes, 60),
    sma20: trailingMean(closes, 20),
    sma50: trailingMean(closes, 50),
    sma200: trailingMean(closes, 200),
    rsi14: rsi14(closes),
    macd: macdResult.line,
    macdSignal: macdResult.signal,
    annualizedVolatility20: volatility20(closes),
    volumeChange: volumes.at(-2)! > 0 ? volumes.at(-1)! / volumes.at(-2)! - 1 : null,
    averageVolume20: trailingMean(volumes, 20),
    drawdownFromPeak: lastClose / peak - 1,
    distanceFrom52WeekHigh: recentHighs ? lastClose / Math.max(...recentHighs) - 1 : null,
    distanceFrom52WeekLow: recentLows ? lastClose / Math.min(...recentLows) - 1 : null,
  } };
}
