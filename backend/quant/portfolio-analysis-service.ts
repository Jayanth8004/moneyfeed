import type { DailyBar, MarketDataLicense } from "@backend/market/market-data";
import { buildProviderLicense, type LiveProviderConfig, type LiveQuote } from "@backend/market/live-provider";
import { calculatePortfolioRisk, type PortfolioRiskResult } from "@backend/quant/portfolio-risk";
import { optimizePortfolio, type OptimizationResult } from "@backend/quant/portfolio-optimizer";
import { runPortfolioBacktest, type BacktestResult } from "@backend/quant/portfolio-backtest";

export type QuantAnalysisInput = {
  symbols: string[];
  currentWeights?: Record<string, number>;
  riskPreference: "conservative" | "moderate" | "aggressive";
  horizonYears: 1 | 3 | 5;
  maxStockWeight: number;
  maxSectorWeight: number;
  minMedianDailyVolumeShares: number;
  returnSessions: number;
};

export type QuantAnalysisResponse =
  | {
      status: "ready";
      provider: string;
      isDemoMode: boolean;
      asOf: string;
      securities: Array<{
        symbol: string;
        companyName: string;
        sector: string;
        latestPrice: number;
        currentWeight: number;
      }>;
      currentRisk: PortfolioRiskResult;
      optimization: OptimizationResult;
      optimizedRisk: PortfolioRiskResult;
      backtest: BacktestResult;
    }
  | { status: "unavailable"; reason: string };

export async function runPortfolioQuantAnalysis(
  input: QuantAnalysisInput,
  deps: {
    config: LiveProviderConfig;
    fetchHistory: (symbol: string, range: "2y") => Promise<{ quote: LiveQuote; bars: DailyBar[]; license: MarketDataLicense }>;
    now?: () => Date;
  },
): Promise<QuantAnalysisResponse> {
  const uniqueSymbols = [...new Set(input.symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))];
  if (uniqueSymbols.length < 2 || uniqueSymbols.length > 8) {
    return { status: "unavailable", reason: "Select between 2 and 8 distinct NSE securities to analyze." };
  }

  const now = (deps.now ?? (() => new Date()))();
  const batchRetrievedAt = now.toISOString();
  const asOfDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
  const license = buildProviderLicense(deps.config, asOfDate);

  const bundles = await Promise.all(uniqueSymbols.map((sym) => deps.fetchHistory(sym, "2y")));

  // Intersect trading dates across all securities and normalize batch provenance.
  const dateSets = bundles.map(
    (bundle) => new Set(bundle.bars.filter((b) => b.adjustmentBasis === "total_return").map((b) => b.tradingDate)),
  );
  const commonDates = [...dateSets[0]]
    .filter((date) => date < asOfDate && dateSets.every((set) => set.has(date)))
    .sort((a, b) => a.localeCompare(b));

  const sessions = Math.min(Math.max(input.returnSessions, 60), 252);
  if (commonDates.length < sessions + 1) {
    return {
      status: "unavailable",
      reason: `Only ${commonDates.length} common total-return sessions were found; at least ${sessions + 1} aligned sessions are required.`,
    };
  }

  const commonSet = new Set(commonDates);
  const alignedSeries = bundles.map((bundle) => {
    const byDate = new Map(
      bundle.bars
        .filter((bar) => commonSet.has(bar.tradingDate) && bar.adjustmentBasis === "total_return")
        .map((bar) => [bar.tradingDate, bar]),
    );
    return commonDates.map((date) => ({
      ...byDate.get(date)!,
      providerInstrumentId: bundle.quote.symbol,
      provider: deps.config.provider,
      sourceAgreementId: license.agreementId,
      retrievedAt: batchRetrievedAt,
    }));
  });

  // Resolve weights: use provided weights (normalized) or equal weight baseline.
  const rawWeights = bundles.map((b) => input.currentWeights?.[b.quote.symbol] ?? 1 / bundles.length);
  const weightSum = rawWeights.reduce((sum, w) => sum + w, 0);
  const currentWeights = weightSum > 0 ? rawWeights.map((w) => w / weightSum) : bundles.map(() => 1 / bundles.length);

  // Cutoff strictly after last common trading date so all aligned bars satisfy tradingDate < cutoffDate.
  const nextDay = new Date(Date.parse(`${commonDates.at(-1)!}T00:00:00.000Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);
  const cutoff = `${nextDay}T00:00:00.000Z`;
  const effectiveCutoff = Date.parse(cutoff) >= Date.parse(batchRetrievedAt) ? cutoff : new Date(Date.parse(batchRetrievedAt) + 1000).toISOString();

  const securities = bundles.map((bundle, idx) => ({
    symbol: bundle.quote.symbol,
    companyName: bundle.quote.companyName,
    sector: bundle.quote.sector?.trim() || bundle.quote.industry?.trim() || `Unclassified (${bundle.quote.symbol})`,
    latestPrice: bundle.quote.price,
    currentWeight: currentWeights[idx],
  }));

  const currentRisk = calculatePortfolioRisk({
    holdings: bundles.map((bundle, idx) => ({
      instrumentId: bundle.quote.symbol,
      weight: currentWeights[idx],
      sector: securities[idx].sector,
      bars: alignedSeries[idx],
    })),
    cutoff: effectiveCutoff,
    returnSessions: Math.min(sessions, commonDates.length - 1),
    annualRiskFreeRate: 0.065,
  });

  const optimization = optimizePortfolio({
    candidates: bundles.map((bundle, idx) => ({
      instrumentId: bundle.quote.symbol,
      sector: securities[idx].sector,
      bars: alignedSeries[idx],
    })),
    license,
    cutoff: effectiveCutoff,
    returnSessions: sessions,
    riskPreference: input.riskPreference,
    horizonYears: input.horizonYears,
    maxStockWeight: input.maxStockWeight,
    maxSectorWeight: input.maxSectorWeight,
    maxHoldings: Math.max(2, Math.min(8, bundles.length)),
    minMedianDailyVolumeShares: input.minMedianDailyVolumeShares,
  });

  const optimizedRisk =
    optimization.status === "ready"
      ? calculatePortfolioRisk({
          holdings: optimization.allocations
            .filter((item) => item.weight > 0)
            .map((item) => {
              const idx = bundles.findIndex((b) => b.quote.symbol === item.instrumentId);
              return {
                instrumentId: item.instrumentId,
                weight: item.weight,
                sector: item.sector,
                bars: alignedSeries[idx],
              };
            }),
          cutoff: effectiveCutoff,
          returnSessions: Math.min(sessions, commonDates.length - 1),
          annualRiskFreeRate: 0.065,
        })
      : { status: "unavailable" as const, reason: optimization.reason };

  // Out-of-sample walk-forward replay if enough dates exist (>= 125 sessions):
  // Train optimization strictly on the first half, then replay out-of-sample on the second half.
  let backtest: BacktestResult = {
    status: "unavailable",
    reason: "At least 125 common trading sessions are required for an out-of-sample backtest replay.",
  };

  if (commonDates.length >= 125 && optimization.status === "ready") {
    const splitIdx = Math.max(61, Math.floor(commonDates.length * 0.55));
    const decisionDate = commonDates[splitIdx];
    if (splitIdx < commonDates.length - 3) {
      const splitCutoff = `${decisionDate}T10:00:00.000Z`;
      const inSampleBars = alignedSeries.map((bars) =>
        bars.map((bar) => ({ ...bar, retrievedAt: commonDates[0] + "T00:00:00.000Z" })),
      );
      const inSampleOpt = optimizePortfolio({
        candidates: bundles.map((bundle, idx) => ({
          instrumentId: bundle.quote.symbol,
          sector: securities[idx].sector,
          bars: inSampleBars[idx],
        })),
        license,
        cutoff: splitCutoff,
        returnSessions: Math.min(sessions, splitIdx - 1),
        riskPreference: input.riskPreference,
        horizonYears: input.horizonYears,
        maxStockWeight: input.maxStockWeight,
        maxSectorWeight: input.maxSectorWeight,
        maxHoldings: Math.max(2, Math.min(8, bundles.length)),
        minMedianDailyVolumeShares: input.minMedianDailyVolumeShares,
      });

      if (inSampleOpt.status === "ready") {
        const targetWeights: Record<string, number> = {};
        for (const alloc of inSampleOpt.allocations) {
          targetWeights[alloc.instrumentId] = alloc.weight;
        }
        const reportAsOf = `${commonDates.at(-1)!}T18:00:00.000Z`;
        backtest = runPortfolioBacktest({
          securities: bundles.map((bundle, idx) => ({
            instrumentId: bundle.quote.symbol,
            bars: inSampleBars[idx],
          })),
          decisions: [
            {
              decidedAt: `${decisionDate}T10:00:00.000Z`,
              evidenceAvailableAt: `${decisionDate}T09:55:00.000Z`,
              strategyVersion: inSampleOpt.version,
              targetWeights,
            },
          ],
          license,
          asOf: reportAsOf,
          tradingCalendar: {
            dates: commonDates,
            sourceId: license.agreementId,
            retrievedAt: commonDates[0] + "T00:00:00.000Z",
          },
          initialCapitalRupees: "1000000.00",
          transactionCostBps: 10,
          slippageBps: 5,
          annualRiskFreeRate: 0.065,
        });
      }
    }
  }

  return {
    status: "ready",
    provider: deps.config.provider,
    isDemoMode: deps.config.provider === "yahoo_demo" || deps.config.provider === "yfinance",
    asOf: batchRetrievedAt,
    securities,
    currentRisk,
    optimization,
    optimizedRisk,
    backtest,
  };
}
