import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeRecordedSales } from "../src/tax/recorded-sale-summary.ts";

test("recorded sales aggregate exactly by April-to-March year without netting away loss visibility", () => {
  const summary = summarizeRecordedSales([
    { soldOn: "2026-03-31", gainBeforeTaxRupees: "100.25" },
    { soldOn: "2026-04-01", gainBeforeTaxRupees: "10000000.00" },
    { soldOn: "2026-12-10", gainBeforeTaxRupees: "-200000.50" },
    { soldOn: "2026-12-10", gainBeforeTaxRupees: "0.00" },
  ]);
  assert.deepEqual(summary, { status: "ready", years: [
    { yearLabel: "Tax Year 2026-27", saleCount: 3, grossGainsRupees: "10000000.00",
      grossLossesRupees: "200000.50", netGainOrLossRupees: "9799999.50" },
    { yearLabel: "FY 2025-26", saleCount: 1, grossGainsRupees: "100.25",
      grossLossesRupees: "0.00", netGainOrLossRupees: "100.25" },
  ] });
});

test("a malformed sale prevents a partial annual summary", () => {
  assert.equal(summarizeRecordedSales([
    { soldOn: "2026-04-01", gainBeforeTaxRupees: "100.00" },
    { soldOn: "2026-02-30", gainBeforeTaxRupees: "-10.00" },
  ]).status, "unavailable");
  assert.equal(summarizeRecordedSales([{ soldOn: "2026-04-01", gainBeforeTaxRupees: "₹100" }]).status, "unavailable");
});
