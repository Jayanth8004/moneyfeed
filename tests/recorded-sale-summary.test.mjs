import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeRecordedSales } from "../backend/tax/recorded-sale-summary.ts";

test("recorded sales aggregate exactly by April-to-March year without netting away loss visibility", () => {
  const summary = summarizeRecordedSales([
    { acquiredOn: "2025-03-30", soldOn: "2026-03-31", gainBeforeTaxRupees: "100.25" },
    { acquiredOn: "2026-03-01", soldOn: "2026-04-01", gainBeforeTaxRupees: "10000000.00" },
    { acquiredOn: "2025-12-09", soldOn: "2026-12-10", gainBeforeTaxRupees: "-200000.50" },
    { acquiredOn: "2026-12-10", soldOn: "2026-12-10", gainBeforeTaxRupees: "0.00" },
  ]);
  assert.deepEqual(summary, { status: "ready", years: [
    { yearLabel: "Tax Year 2026-27", saleCount: 3, grossGainsRupees: "10000000.00",
      grossLossesRupees: "200000.50", netGainOrLossRupees: "9799999.50",
      shortTerm: { saleCount: 2, grossGainsRupees: "10000000.00", grossLossesRupees: "0.00" },
      longTerm: { saleCount: 1, grossGainsRupees: "0.00", grossLossesRupees: "200000.50" } },
    { yearLabel: "FY 2025-26", saleCount: 1, grossGainsRupees: "100.25",
      grossLossesRupees: "0.00", netGainOrLossRupees: "100.25",
      shortTerm: { saleCount: 0, grossGainsRupees: "0.00", grossLossesRupees: "0.00" },
      longTerm: { saleCount: 1, grossGainsRupees: "100.25", grossLossesRupees: "0.00" } },
  ] });
});

test("a malformed sale prevents a partial annual summary", () => {
  assert.equal(summarizeRecordedSales([
    { acquiredOn: "2025-03-31", soldOn: "2026-04-01", gainBeforeTaxRupees: "100.00" },
    { acquiredOn: "2025-03-31", soldOn: "2026-02-30", gainBeforeTaxRupees: "-10.00" },
  ]).status, "unavailable");
  assert.equal(summarizeRecordedSales([{ acquiredOn: "2025-03-31", soldOn: "2026-04-01", gainBeforeTaxRupees: "₹100" }]).status, "unavailable");
  assert.equal(summarizeRecordedSales([{ acquiredOn: "2026-04-02", soldOn: "2026-04-01", gainBeforeTaxRupees: "100.00" }]).status, "unavailable");
});
