import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateDirectionalAblation } from "../backend/quant/directional-evaluation.ts";

// Synthetic TEST-ONLY labels and probabilities. These are not trained market predictions.
function observations() {
  return Array.from({ length: 40 }, (_, index) => {
    const day = new Date(Date.UTC(2026, 0, 1 + index));
    const decidedAt = new Date(day.valueOf() + 16 * 3_600_000).toISOString();
    const labelAvailableAt = new Date(day.valueOf() + 36 * 3_600_000).toISOString();
    const actualUp = index % 2 === 0;
    return { id: `TEST-ONLY-${index}`, instrumentId: "TEST-ONLY-SECURITY", decidedAt,
      labelAvailableAt, actualUp,
      technicalEvidenceAt: new Date(day.valueOf() + 14 * 3_600_000).toISOString(),
      newsEvidenceAt: new Date(day.valueOf() + 15 * 3_600_000).toISOString(),
      technicalProbabilityUp: actualUp ? 0.6 : 0.4,
      newsEnhancedProbabilityUp: actualUp ? 0.8 : 0.2 };
  });
}
const request = () => ({ observations: observations(), technicalModelVersion: "synthetic-technical-v1",
  newsEnhancedModelVersion: "synthetic-news-v1", trainingLabelsAvailableThrough: "2025-12-20T00:00:00Z", trainingUpRate: 0.5,
  holdoutStart: "2026-01-01T00:00:00Z", holdoutEnd: "2026-02-20T00:00:00Z",
  asOf: "2026-03-01T00:00:00Z", embargoDays: 5 });

test("paired holdout reports classification and calibration metrics without claiming news value", () => {
  const result = evaluateDirectionalAblation(request());
  assert.equal(result.status, "ready", result.reason);
  if (result.status !== "ready") return;
  assert.equal(result.pairedObservations, 40);
  assert.equal(result.technicalCoverage, 1);
  assert.equal(result.newsEnhancedCoverage, 1);
  assert.equal(result.technicalOnly.balancedAccuracy, 1);
  assert.equal(result.technicalOnly.rocAuc, 1);
  assert.ok(Math.abs(result.classPriorBaseline.brierScore - 0.25) < 1e-12);
  assert.equal(result.classPriorBaseline.rocAuc, 0.5);
  assert.equal(result.classPriorBaseline.downPrecision, null);
  assert.ok(Math.abs(result.technicalOnly.brierScore - 0.16) < 1e-12);
  assert.ok(Math.abs(result.technicalPlusNews.brierScore - 0.04) < 1e-12);
  assert.ok(result.deltaBrierScore < 0);
  assert.equal(result.newsAddedValue, "not_established");
});

test("coverage is explicit and a missing model prediction cannot cherry-pick paired metrics", () => {
  const data = request();
  data.observations[0].newsEnhancedProbabilityUp = null;
  const result = evaluateDirectionalAblation(data);
  assert.equal(result.status, "ready");
  if (result.status !== "ready") return;
  assert.equal(result.newsEnhancedCoverage, 39 / 40);
  assert.equal(result.pairedCoverage, 39 / 40);
  assert.equal(result.technicalOnly.observations, 39);
  assert.equal(result.technicalPlusNews.observations, 39);
});

test("future evidence, overlapping labels, invalid probabilities, and thin cohorts abstain", () => {
  const future = request();
  future.observations[0].newsEvidenceAt = "2026-01-03T00:00:00Z";
  assert.match(evaluateDirectionalAblation(future).reason, /evidence/);
  assert.match(evaluateDirectionalAblation({ ...request(), trainingLabelsAvailableThrough: "2025-12-30T00:00:00Z" }).reason, /embargo/);
  const invalid = request();
  invalid.observations[0].technicalProbabilityUp = 1.2;
  assert.match(evaluateDirectionalAblation(invalid).reason, /probability/);
  assert.match(evaluateDirectionalAblation({ ...request(), observations: observations().slice(0, 20) }).reason, /insufficient/);
});
