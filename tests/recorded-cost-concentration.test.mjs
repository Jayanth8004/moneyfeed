import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeRecordedCostConcentration } from "../backend/quant/recorded-cost-concentration.ts";

// Synthetic TEST-ONLY user entries. No market price or return is inferred from these records.
const lots = [
  { id: "lot-a1", isin: "INE123456789", issuerLabel: "Synthetic A", quantity: 10, unitCostRupees: "100.00" },
  { id: "lot-a2", isin: "INE123456789", issuerLabel: "Synthetic A", quantity: 5, unitCostRupees: "200.00" },
  { id: "lot-b", isin: "INE987654321", issuerLabel: "Synthetic B", quantity: 4, unitCostRupees: "250.00" },
];
const sales = [{ id: "sale-a", lotId: "lot-a1", quantity: 5 }];

test("recorded cost concentration aggregates remaining shares by ISIN after sales", () => {
  const result = summarizeRecordedCostConcentration(lots, sales);
  assert.equal(result.status, "ready");
  if (result.status !== "ready") return;
  assert.equal(result.totalRecordedCostRupees, "2500.00");
  assert.equal(result.holdingCount, 2);
  assert.deepEqual(result.holdings.map(({ isin, remainingShares, recordedCostRupees, shareBasisPoints }) =>
    ({ isin, remainingShares, recordedCostRupees, shareBasisPoints })), [
    { isin: "INE123456789", remainingShares: 10, recordedCostRupees: "1500.00", shareBasisPoints: 6000 },
    { isin: "INE987654321", remainingShares: 4, recordedCostRupees: "1000.00", shareBasisPoints: 4000 },
  ]);
});

test("fully sold recorded lots have no remaining cost weight", () => {
  assert.deepEqual(summarizeRecordedCostConcentration([lots[0]],
    [{ id: "sale-all", lotId: "lot-a1", quantity: 10 }]), { status: "empty" });
  assert.deepEqual(summarizeRecordedCostConcentration([], []), { status: "empty" });
});

test("invalid, oversold, orphaned, or zero-cost records suppress the whole concentration", () => {
  const cases = [
    [lots, [{ id: "oversold", lotId: "lot-a1", quantity: 11 }]],
    [lots, [{ id: "orphan", lotId: "missing", quantity: 1 }]],
    [[{ ...lots[0], unitCostRupees: "bad" }], []],
    [[{ ...lots[0], unitCostRupees: "0.00" }], []],
    [[lots[0], { ...lots[0] }], []],
    [[lots[0], { ...lots[1], issuerLabel: "Conflicting issuer" }], []],
  ];
  for (const [entries, exits] of cases)
    assert.equal(summarizeRecordedCostConcentration(entries, exits).status, "unavailable");
});
