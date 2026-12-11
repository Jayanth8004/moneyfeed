export const DIRECTIONAL_EVALUATION_VERSION = "paired-holdout-v1";

export type DirectionalObservation = {
  id: string;
  instrumentId: string;
  decidedAt: string;
  labelAvailableAt: string;
  actualUp: boolean;
  technicalEvidenceAt: string;
  newsEvidenceAt: string | null;
  technicalProbabilityUp: number | null;
  newsEnhancedProbabilityUp: number | null;
};

export type ClassificationMetrics = {
  observations: number;
  upPrecision: number | null;
  downPrecision: number | null;
  upRecall: number;
  downRecall: number;
  balancedAccuracy: number;
  macroF1: number | null;
  rocAuc: number;
  brierScore: number;
  logLoss: number;
  expectedCalibrationError: number;
  confusion: { trueUp: number; falseUp: number; trueDown: number; falseDown: number };
};

export type EvaluationResult =
  | { status: "ready"; version: typeof DIRECTIONAL_EVALUATION_VERSION;
      holdoutStart: string; holdoutEnd: string; asOf: string; pairedObservations: number;
      upOutcomes: number; downOutcomes: number; technicalCoverage: number;
      newsEnhancedCoverage: number; pairedCoverage: number;
      classPriorBaseline: ClassificationMetrics;
      technicalOnly: ClassificationMetrics; technicalPlusNews: ClassificationMetrics;
      deltaBrierScore: number; deltaBalancedAccuracy: number;
      newsAddedValue: "not_established";
      limitations: string[] }
  | { status: "unavailable"; reason: string };

function timestamp(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const day = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(day.valueOf()) || day.toISOString().slice(0, 10) !== value.slice(0, 10)) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function metrics(rows: Array<{ actualUp: boolean; probabilityUp: number }>): ClassificationMetrics {
  const trueUp = rows.filter((row) => row.actualUp && row.probabilityUp >= 0.5).length;
  const falseUp = rows.filter((row) => !row.actualUp && row.probabilityUp >= 0.5).length;
  const trueDown = rows.filter((row) => !row.actualUp && row.probabilityUp < 0.5).length;
  const falseDown = rows.filter((row) => row.actualUp && row.probabilityUp < 0.5).length;
  const upPrecision = trueUp + falseUp ? trueUp / (trueUp + falseUp) : null;
  const downPrecision = trueDown + falseDown ? trueDown / (trueDown + falseDown) : null;
  const upRecall = trueUp / (trueUp + falseDown);
  const downRecall = trueDown / (trueDown + falseUp);
  const upF1 = upPrecision === null || upPrecision + upRecall === 0 ? null : 2 * upPrecision * upRecall / (upPrecision + upRecall);
  const downF1 = downPrecision === null || downPrecision + downRecall === 0 ? null : 2 * downPrecision * downRecall / (downPrecision + downRecall);
  const positives = trueUp + falseDown;
  const negatives = trueDown + falseUp;
  const ranked = [...rows].sort((a, b) => a.probabilityUp - b.probabilityUp);
  let positiveRanks = 0;
  for (let index = 0; index < ranked.length;) {
    let end = index + 1;
    while (end < ranked.length && ranked[end].probabilityUp === ranked[index].probabilityUp) end++;
    const averageRank = (index + 1 + end) / 2;
    positiveRanks += ranked.slice(index, end).filter((row) => row.actualUp).length * averageRank;
    index = end;
  }
  const rocAuc = (positiveRanks - positives * (positives + 1) / 2) / (positives * negatives);
  const brierScore = rows.reduce((sum, row) => sum + (row.probabilityUp - Number(row.actualUp)) ** 2, 0) / rows.length;
  const logLoss = rows.reduce((sum, row) => {
    const probability = Math.max(1e-15, Math.min(1 - 1e-15, row.probabilityUp));
    return sum - (row.actualUp ? Math.log(probability) : Math.log(1 - probability));
  }, 0) / rows.length;
  let expectedCalibrationError = 0;
  for (let bin = 0; bin < 10; bin++) {
    const bucket = rows.filter((row) => Math.min(9, Math.floor(row.probabilityUp * 10)) === bin);
    if (!bucket.length) continue;
    const meanProbability = bucket.reduce((sum, row) => sum + row.probabilityUp, 0) / bucket.length;
    const upFrequency = bucket.filter((row) => row.actualUp).length / bucket.length;
    expectedCalibrationError += bucket.length / rows.length * Math.abs(meanProbability - upFrequency);
  }
  return { observations: rows.length, upPrecision, downPrecision, upRecall, downRecall,
    balancedAccuracy: (upRecall + downRecall) / 2,
    macroF1: upF1 === null || downF1 === null ? null : (upF1 + downF1) / 2,
    rocAuc, brierScore, logLoss, expectedCalibrationError,
    confusion: { trueUp, falseUp, trueDown, falseDown } };
}

export function evaluateDirectionalAblation(input: {
  observations: DirectionalObservation[];
  technicalModelVersion: string;
  newsEnhancedModelVersion: string;
  trainingLabelsAvailableThrough: string;
  trainingUpRate: number;
  holdoutStart: string;
  holdoutEnd: string;
  asOf: string;
  embargoDays: number;
  minimumPairedObservations?: number;
}): EvaluationResult {
  const unavailable = (reason: string): EvaluationResult => ({ status: "unavailable", reason });
  const trainingEnd = timestamp(input.trainingLabelsAvailableThrough);
  const start = timestamp(input.holdoutStart);
  const end = timestamp(input.holdoutEnd);
  const asOf = timestamp(input.asOf);
  const minimum = input.minimumPairedObservations ?? 30;
  if (trainingEnd === null || start === null || end === null || asOf === null ||
      !Number.isInteger(input.embargoDays) || input.embargoDays < 0 || input.embargoDays > 365 ||
      trainingEnd + input.embargoDays * 86_400_000 >= start || start >= end || end > asOf ||
      !input.technicalModelVersion.trim() || !input.newsEnhancedModelVersion.trim() ||
      !Number.isFinite(input.trainingUpRate) || input.trainingUpRate < 0 || input.trainingUpRate > 1 ||
      !Number.isInteger(minimum) || minimum < 30)
    return unavailable("The chronological holdout, embargo, or model versions are invalid.");
  if (!input.observations.length || input.observations.length > 1_000_000 ||
      new Set(input.observations.map((row) => row.id)).size !== input.observations.length)
    return unavailable("The evaluation needs distinct held-out observations.");

  let previousDecision = -Infinity;
  for (const row of input.observations) {
    const decisionTime = timestamp(row.decidedAt);
    const labelTime = timestamp(row.labelAvailableAt);
    const technicalTime = timestamp(row.technicalEvidenceAt);
    const newsTime = row.newsEvidenceAt === null ? null : timestamp(row.newsEvidenceAt);
    if (!row.id.trim() || !row.instrumentId.trim() || decisionTime === null || labelTime === null || technicalTime === null ||
        typeof row.actualUp !== "boolean" ||
        decisionTime < start || decisionTime > end || decisionTime < previousDecision || labelTime <= decisionTime ||
        labelTime > asOf || technicalTime > decisionTime ||
        (row.newsEvidenceAt !== null && (newsTime === null || newsTime > decisionTime)) ||
        (row.technicalProbabilityUp !== null && (!Number.isFinite(row.technicalProbabilityUp) || row.technicalProbabilityUp < 0 || row.technicalProbabilityUp > 1)) ||
        (row.newsEnhancedProbabilityUp !== null && (!Number.isFinite(row.newsEnhancedProbabilityUp) || row.newsEnhancedProbabilityUp < 0 || row.newsEnhancedProbabilityUp > 1)) ||
        (row.newsEnhancedProbabilityUp !== null && row.newsEvidenceAt === null))
      return unavailable("An observation has invalid identity, chronology, evidence, or probability.");
    previousDecision = decisionTime;
  }
  const paired = input.observations.filter((row) => row.technicalProbabilityUp !== null && row.newsEnhancedProbabilityUp !== null);
  if (paired.length < minimum || !paired.some((row) => row.actualUp) || !paired.some((row) => !row.actualUp))
    return unavailable("The paired holdout has insufficient observations or lacks an outcome class.");
  const technicalOnly = metrics(paired.map((row) => ({ actualUp: row.actualUp, probabilityUp: row.technicalProbabilityUp! })));
  const technicalPlusNews = metrics(paired.map((row) => ({ actualUp: row.actualUp, probabilityUp: row.newsEnhancedProbabilityUp! })));
  const classPriorBaseline = metrics(paired.map((row) => ({ actualUp: row.actualUp, probabilityUp: input.trainingUpRate })));
  if ([classPriorBaseline, technicalOnly, technicalPlusNews].some((result) => [result.balancedAccuracy, result.rocAuc,
    result.brierScore, result.logLoss, result.expectedCalibrationError].some((value) => !Number.isFinite(value))))
    return unavailable("Evaluation arithmetic is outside the supported range.");
  return { status: "ready", version: DIRECTIONAL_EVALUATION_VERSION,
    holdoutStart: input.holdoutStart, holdoutEnd: input.holdoutEnd, asOf: input.asOf,
    pairedObservations: paired.length, upOutcomes: paired.filter((row) => row.actualUp).length,
    downOutcomes: paired.filter((row) => !row.actualUp).length,
    technicalCoverage: input.observations.filter((row) => row.technicalProbabilityUp !== null).length / input.observations.length,
    newsEnhancedCoverage: input.observations.filter((row) => row.newsEnhancedProbabilityUp !== null).length / input.observations.length,
    pairedCoverage: paired.length / input.observations.length,
    classPriorBaseline, technicalOnly, technicalPlusNews,
    deltaBrierScore: technicalPlusNews.brierScore - technicalOnly.brierScore,
    deltaBalancedAccuracy: technicalPlusNews.balancedAccuracy - technicalOnly.balancedAccuracy,
    newsAddedValue: "not_established",
    limitations: [
      "This compares paired held-out predictions with a supplied training-period class-prior baseline; no training, calibration fitting, cost model, or significance test is performed here.",
      "Evidence and label timestamps must be backed by source lineage; this evaluator cannot prove that an upstream model was trained without leakage.",
      "A lower Brier score alone does not establish tradable value or justify a public news-improvement claim.",
    ] };
}
