export const DIRECTIONAL_BASELINE_VERSION = "logistic-l2-v1";

export type LabeledFeatureRow = {
  id: string;
  decidedAt: string;
  evidenceAvailableAt: string;
  labelAvailableAt: string;
  actualUp: boolean;
  sourceAgreementId: string;
  featureVersion: string;
  values: Record<string, number | null>;
};

export type DirectionalBaseline = {
  version: typeof DIRECTIONAL_BASELINE_VERSION;
  trainedThrough: string;
  sourceAgreementId: string;
  featureVersion: string;
  featureNames: string[];
  observations: number;
  upObservations: number;
  means: number[];
  scales: number[];
  intercept: number;
  coefficients: number[];
};

export type BaselineTrainingResult =
  | { status: "ready"; model: DirectionalBaseline; excludedUnavailableLabels: number }
  | { status: "unavailable"; reason: string };

function time(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && !Number.isNaN(new Date(parsed).valueOf()) ? parsed : null;
}

function sigmoid(value: number): number {
  if (value >= 0) return 1 / (1 + Math.exp(-value));
  const exp = Math.exp(value);
  return exp / (1 + exp);
}

function featureVector(values: Record<string, number | null>, names: string[]): number[] | null {
  if (Object.keys(values).length !== names.length || names.some((name) => !Object.hasOwn(values, name))) return null;
  const vector = names.map((name) => values[name]);
  return vector.every((value) => typeof value === "number" && Number.isFinite(value)) ? vector as number[] : null;
}

/** Fits a deterministic research baseline. No calibration or publishable signal is implied. */
export function trainDirectionalBaseline(input: {
  rows: LabeledFeatureRow[];
  featureNames: string[];
  trainingLabelsAvailableThrough: string;
  minimumPerClass?: number;
}): BaselineTrainingResult {
  const unavailable = (reason: string): BaselineTrainingResult => ({ status: "unavailable", reason });
  const cutoff = time(input.trainingLabelsAvailableThrough);
  const minimum = input.minimumPerClass ?? 30;
  if (cutoff === null || !Number.isInteger(minimum) || minimum < 2 ||
      !input.featureNames.length || input.featureNames.length > 64 ||
      input.featureNames.some((name) => !name.trim()) ||
      new Set(input.featureNames).size !== input.featureNames.length)
    return unavailable("The training cutoff, feature schema, or class minimum is invalid.");
  if (!input.rows.length || input.rows.length > 1_000_000 ||
      new Set(input.rows.map((row) => row.id)).size !== input.rows.length)
    return unavailable("Training requires distinct observations.");
  const selected: Array<{ vector: number[]; actualUp: boolean }> = [];
  let excludedUnavailableLabels = 0;
  let sourceAgreementId: string | null = null;
  let featureVersion: string | null = null;
  for (const row of input.rows) {
    const decided = time(row.decidedAt);
    const evidence = time(row.evidenceAvailableAt);
    const label = time(row.labelAvailableAt);
    if (!row.id.trim() || !row.sourceAgreementId.trim() || !row.featureVersion.trim() ||
        decided === null || evidence === null || label === null ||
        evidence > decided || label <= decided || typeof row.actualUp !== "boolean")
      return unavailable("An observation has invalid identity, provenance, or chronology.");
    if (label > cutoff) { excludedUnavailableLabels++; continue; }
    const vector = featureVector(row.values, input.featureNames);
    if (vector === null) return unavailable("A training observation has missing, invalid, or mismatched features.");
    if (sourceAgreementId !== null && sourceAgreementId !== row.sourceAgreementId ||
        featureVersion !== null && featureVersion !== row.featureVersion)
      return unavailable("Training observations mix source agreements or feature versions.");
    sourceAgreementId = row.sourceAgreementId;
    featureVersion = row.featureVersion;
    selected.push({ vector, actualUp: row.actualUp });
  }
  const ups = selected.filter((row) => row.actualUp).length;
  if (ups < minimum || selected.length - ups < minimum)
    return unavailable("Too few cutoff-eligible observations in one or both outcome classes.");
  const means = input.featureNames.map((_, index) =>
    selected.reduce((sum, row) => sum + row.vector[index], 0) / selected.length);
  const scales = means.map((mean, index) => {
    const variance = selected.reduce((sum, row) => sum + (row.vector[index] - mean) ** 2, 0) / selected.length;
    return variance > 0 ? Math.sqrt(variance) : 1;
  });
  if (![...means, ...scales].every(Number.isFinite)) return unavailable("Feature scaling overflowed.");
  const standardized = selected.map((row) => row.vector.map((value, index) => (value - means[index]) / scales[index]));
  if (standardized.some((row) => row.some((value) => !Number.isFinite(value))))
    return unavailable("Standardized features overflowed.");
  let intercept = Math.log(ups / (selected.length - ups));
  const coefficients = input.featureNames.map(() => 0);
  const regularization = 0.01;
  for (let iteration = 0; iteration < 800; iteration++) {
    let interceptGradient = 0;
    const gradients = coefficients.map(() => 0);
    for (let row = 0; row < selected.length; row++) {
      const score = intercept + coefficients.reduce((sum, coefficient, index) => sum + coefficient * standardized[row][index], 0);
      const error = sigmoid(score) - Number(selected[row].actualUp);
      interceptGradient += error;
      for (let index = 0; index < gradients.length; index++) gradients[index] += error * standardized[row][index];
    }
    intercept -= 0.1 * interceptGradient / selected.length;
    for (let index = 0; index < coefficients.length; index++)
      coefficients[index] -= 0.1 * (gradients[index] / selected.length + regularization * coefficients[index]);
  }
  if (![intercept, ...coefficients].every(Number.isFinite)) return unavailable("Model fitting overflowed.");
  return { status: "ready", excludedUnavailableLabels, model: {
    version: DIRECTIONAL_BASELINE_VERSION, trainedThrough: input.trainingLabelsAvailableThrough,
    sourceAgreementId: sourceAgreementId!, featureVersion: featureVersion!,
    featureNames: [...input.featureNames], observations: selected.length, upObservations: ups,
    means, scales, intercept, coefficients,
  } };
}

export function predictDirectionalBaseline(model: DirectionalBaseline, input: {
  decidedAt: string;
  evidenceAvailableAt: string;
  sourceAgreementId: string;
  featureVersion: string;
  values: Record<string, number | null>;
}): { status: "ready"; probabilityUp: number } | { status: "unavailable"; reason: string } {
  const unavailable = (reason: string) => ({ status: "unavailable" as const, reason });
  const decided = time(input.decidedAt);
  const evidence = time(input.evidenceAvailableAt);
  const trained = time(model.trainedThrough);
  if (decided === null || evidence === null || trained === null || decided <= trained || evidence > decided)
    return unavailable("Prediction evidence is unavailable at the decision time or overlaps training.");
  if (input.sourceAgreementId !== model.sourceAgreementId || input.featureVersion !== model.featureVersion)
    return unavailable("Prediction provenance differs from the fitted model.");
  const vector = featureVector(input.values, model.featureNames);
  if (vector === null || model.means.length !== vector?.length || model.scales.length !== vector?.length ||
      model.coefficients.length !== vector?.length ||
      ![model.intercept, ...model.means, ...model.scales, ...model.coefficients].every(Number.isFinite) ||
      model.scales.some((scale) => scale <= 0))
    return unavailable("Prediction features or model parameters are incomplete or invalid.");
  const score = model.intercept + vector.reduce((sum, value, index) =>
    sum + model.coefficients[index] * (value - model.means[index]) / model.scales[index], 0);
  if (!Number.isFinite(score)) return unavailable("Prediction arithmetic overflowed.");
  return { status: "ready", probabilityUp: sigmoid(score) };
}
