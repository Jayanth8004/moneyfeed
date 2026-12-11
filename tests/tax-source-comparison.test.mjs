import assert from "node:assert/strict";
import { test } from "node:test";
import { compareTaxSourceSnapshots } from "../scripts/tax-source-comparison.mjs";

const hashA = "a".repeat(64);
const hashB = "b".repeat(64);
const source = { id: "official-section", url: "https://example.test/official-section", sha256: hashA };
const baseline = { reviewedOn: "2026-12-10", sources: [source] };

test("tax source comparison reports page changes and inventory drift", () => {
  assert.deepEqual(compareTaxSourceSnapshots([source], baseline), []);
  assert.deepEqual(compareTaxSourceSnapshots([{ ...source, sha256: hashB }], baseline),
    [{ id: source.id, kind: "changed", url: source.url }]);
  assert.deepEqual(compareTaxSourceSnapshots([], baseline),
    [{ id: source.id, kind: "removed", url: source.url }]);
  assert.deepEqual(compareTaxSourceSnapshots([source], { reviewedOn: "2026-12-10", sources: [] }),
    [{ id: source.id, kind: "added", url: source.url }]);
});

test("tax source comparison rejects malformed and duplicated inventories", () => {
  assert.throws(() => compareTaxSourceSnapshots([source, source], baseline));
  assert.throws(() => compareTaxSourceSnapshots([source], { reviewedOn: "bad", sources: [source] }));
  assert.throws(() => compareTaxSourceSnapshots([source], { reviewedOn: "2026-12-10", sources: [{ ...source, sha256: "bad" }] }));
});
