import assert from "node:assert/strict";
import { test } from "node:test";
import { estimateListedEquityCapitalGains } from "../src/tax/listed-equity-estimator.ts";

// Synthetic TEST-ONLY amounts/dates. These are math fixtures, not taxpayer records or market facts.
const currentSale = {
  acquiredOn: "2025-12-09",
  transferredOn: "2026-12-10",
  acquisitionCostRupees: "100000.00",
  saleProceedsRupees: "400000.00",
  transferExpensesRupees: "0.00",
  sttPaidAtAcquisition: true,
  sttPaidAtTransfer: true,
  otherQualifyingAnnualLtcgRupees: "100000.00",
};

test("listed-equity LTCG uses the annual threshold and current Tax Year law version", () => {
  const result = estimateListedEquityCapitalGains(currentSale);
  assert.equal(result.status, "estimated");
  if (result.status !== "estimated") return;
  assert.equal(result.taxAct, "Income-tax Act, 2025");
  assert.equal(result.taxYear, "Tax Year 2026-27");
  assert.equal(result.holdingType, "long_term");
  assert.equal(result.gainRupees, "300000.00");
  assert.equal(result.taxableGainRupees, "275000.00");
  assert.equal(result.estimatedBaseIncomeTaxRupees, "34375.00");
  assert.match(result.notices.join(" "), /not a TDS/i);
});

test("a holding period of exactly twelve months remains short-term", () => {
  const result = estimateListedEquityCapitalGains({
    ...currentSale,
    acquiredOn: "2025-12-10",
    transferredOn: "2026-12-10",
    saleProceedsRupees: "200000.00",
    otherQualifyingAnnualLtcgRupees: "0.00",
  });
  assert.equal(result.status, "estimated");
  if (result.status !== "estimated") return;
  assert.equal(result.holdingType, "short_term");
  assert.equal(result.estimatedBaseIncomeTaxRupees, "20000.00");
});

test("the FY 2025-26 transfer stays under the 1961 Act during the transition", () => {
  const result = estimateListedEquityCapitalGains({
    ...currentSale,
    acquiredOn: "2025-03-30",
    transferredOn: "2026-03-31",
    otherQualifyingAnnualLtcgRupees: "0.00",
  });
  assert.equal(result.status, "estimated");
  if (result.status !== "estimated") return;
  assert.equal(result.taxAct, "Income-tax Act, 1961");
  assert.equal(result.taxYear, "FY 2025-26 / AY 2026-27");
});

test("STT eligibility and unsupported historic transfers do not produce a guessed estimate", () => {
  const noStt = estimateListedEquityCapitalGains({ ...currentSale, sttPaidAtTransfer: false });
  assert.deepEqual(noStt, {
    status: "requires_context",
    reason: "The special listed-equity tax treatment depends on STT conditions and can have exceptions. Confirm eligibility from your contract notes or with a tax professional.",
  });
  const historic = estimateListedEquityCapitalGains({ ...currentSale, acquiredOn: "2024-01-01", transferredOn: "2024-07-22" });
  assert.equal(historic.status, "unsupported");
});

test("invalid dates and currency strings are rejected", () => {
  assert.equal(estimateListedEquityCapitalGains({ ...currentSale, transferredOn: "2026-02-30" }).status, "invalid_input");
  assert.equal(estimateListedEquityCapitalGains({ ...currentSale, saleProceedsRupees: "₹400,000" }).status, "invalid_input");
});

test("pauses estimates after the rule review freshness window", () => {
  const result = estimateListedEquityCapitalGains(currentSale, "2027-03-11");
  assert.equal(result.status, "requires_context");
  if (result.status === "requires_context") assert.match(result.reason, /paused after 90 days/i);
});
