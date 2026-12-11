import assert from "node:assert/strict";
import test from "node:test";
import { predictDirectionalBaseline, trainDirectionalBaseline, type LabeledFeatureRow } from "./directional-baseline";

const day = (offset: number) => new Date(Date.UTC(2025, 0, 1 + offset)).toISOString();
const rows: LabeledFeatureRow[] = Array.from({ length: 80 }, (_, index) => ({
  id: String(index), decidedAt: day(index), evidenceAvailableAt: day(index),
  labelAvailableAt: day(index + 1), actualUp: index % 2 === 0,
  sourceAgreementId: "research-license", featureVersion: "daily-v1",
  values: { momentum: index % 2 === 0 ? 1 : -1, constant: 5 },
}));

test("baseline learns a labeled pattern and abstains on mismatched or missing evidence", () => {
  const result = trainDirectionalBaseline({ rows, featureNames: ["momentum", "constant"],
    trainingLabelsAvailableThrough: day(81) });
  assert.equal(result.status, "ready");
  if (result.status !== "ready") return;
  assert.equal(result.model.observations, 80);
  assert.equal(result.model.scales[1], 1);
  const base = { decidedAt: day(90), evidenceAvailableAt: day(89), sourceAgreementId: "research-license",
    featureVersion: "daily-v1", values: { momentum: 1, constant: 5 } };
  const up = predictDirectionalBaseline(result.model, base);
  const down = predictDirectionalBaseline(result.model, { ...base, values: { momentum: -1, constant: 5 } });
  assert.equal(up.status, "ready");
  assert.equal(down.status, "ready");
  if (up.status === "ready" && down.status === "ready") {
    assert.ok(up.probabilityUp > 0.8);
    assert.ok(down.probabilityUp < 0.2);
  }
  assert.equal(predictDirectionalBaseline(result.model, { ...base, evidenceAvailableAt: day(91) }).status, "unavailable");
  assert.equal(predictDirectionalBaseline(result.model, { ...base, values: { momentum: null, constant: 5 } }).status, "unavailable");
  assert.equal(predictDirectionalBaseline(result.model, { ...base, sourceAgreementId: "other" }).status, "unavailable");
  assert.equal(predictDirectionalBaseline(result.model, { ...base, decidedAt: day(80) }).status, "unavailable");
});

test("labels and their feature values after the cutoff cannot enter fitting", () => {
  const contaminated = [...rows, { ...rows[0], id: "future", decidedAt: day(90),
    evidenceAvailableAt: day(90), labelAvailableAt: day(91), values: { momentum: null, constant: 5 } }];
  const original = trainDirectionalBaseline({ rows, featureNames: ["momentum", "constant"],
    trainingLabelsAvailableThrough: day(81) });
  const delayed = trainDirectionalBaseline({ rows: contaminated, featureNames: ["momentum", "constant"],
    trainingLabelsAvailableThrough: day(81) });
  assert.equal(original.status, "ready");
  assert.equal(delayed.status, "ready");
  if (original.status === "ready" && delayed.status === "ready") {
    assert.equal(delayed.excludedUnavailableLabels, 1);
    assert.deepEqual(delayed.model, original.model);
  }
});

test("training rejects malformed chronology, mixed provenance, and a missing class", () => {
  const base = { rows, featureNames: ["momentum", "constant"], trainingLabelsAvailableThrough: day(81) };
  assert.equal(trainDirectionalBaseline({ ...base, rows: rows.map((row) => ({ ...row, actualUp: true })) }).status, "unavailable");
  assert.equal(trainDirectionalBaseline({ ...base, rows: [...rows.slice(0, -1), { ...rows.at(-1)!, sourceAgreementId: "other" }] }).status, "unavailable");
  assert.equal(trainDirectionalBaseline({ ...base, rows: [...rows.slice(0, -1), { ...rows.at(-1)!, evidenceAvailableAt: day(100) }] }).status, "unavailable");
  assert.equal(trainDirectionalBaseline({ ...base, featureNames: ["momentum", "momentum"] }).status, "unavailable");
});
