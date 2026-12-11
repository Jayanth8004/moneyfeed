import assert from "node:assert/strict";
import { test } from "node:test";
import { planListedEquityGain } from "../backend/tax/lawful-planning.ts";
import { estimateListedEquityCapitalGains } from "../backend/tax/listed-equity-estimator.ts";

const sale = {
  acquiredOn: "2025-01-01", transferredOn: "2026-12-10",
  acquisitionCostRupees: "1000000.00", saleProceedsRupees: "11000000.00",
  transferExpensesRupees: "0.00", sttPaidAtAcquisition: true,
  sttPaidAtTransfer: true, otherQualifyingAnnualLtcgRupees: "0.00",
};

test("a synthetic one-crore long-term gain shows conditional 2025 Act routes without reducing the estimate", () => {
  const estimate = estimateListedEquityCapitalGains(sale, "2026-12-10");
  assert.equal(estimate.status, "estimated");
  const guide = planListedEquityGain(estimate);
  assert.match(guide.lossRule, /long-term capital loss.*long-term capital gains/i);
  assert.match(guide.reinvestmentRule, /Section 86 may/);
  assert.match(guide.reinvestmentRule, /does not include any relief/);
  assert.ok(guide.reinvestmentChecks.some((check) => /other houses owned/.test(check)));
  if (estimate.status === "estimated") assert.equal(estimate.estimatedBaseIncomeTaxRupees, "1234375.00");
});

test("a short-term gain does not present residential reinvestment as applicable", () => {
  const estimate = estimateListedEquityCapitalGains({ ...sale, acquiredOn: "2026-06-01" }, "2026-12-10");
  assert.match(planListedEquityGain(estimate).reinvestmentRule, /requires an eligible long-term gain/);
});

test("an unsupported sale does not receive year-specific relief guidance", () => {
  assert.match(planListedEquityGain({ status: "unsupported", reason: "outside scope" }).lossRule, /applicable tax-year law/);
});
