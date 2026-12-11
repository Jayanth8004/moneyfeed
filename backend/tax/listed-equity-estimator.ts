import { listedEquityHoldingType, validTaxDate } from "@backend/tax/listed-equity-holding";

const CURRENT_RULES_REVIEW_DATE = "2026-12-10";
const NEW_ACT_START_DATE = "2026-04-01";
const GRANDFATHERING_CUTOFF = "2018-02-01";
const GRANDFATHERING_1961_SOURCE = "https://wmstatic-prd.incometaxindia.gov.in/web/guest/w/section-55-64";
const GRANDFATHERING_2025_SOURCE = "https://wmstatic-prd.incometaxindia.gov.in/web/guest/w/section-90-110";
const RULE_VERSIONS = [{
  version: "IN-LISTED-EQUITY-CG-2024-07-23-v1",
  effectiveFrom: "2024-07-23",
  shortTermRateBasisPoints: 2_000n,
  longTermRateBasisPoints: 1_250n,
  annualLongTermThresholdPaise: 12_500_000n,
  holdingPeriodMonths: 12,
  sources: [
    "https://www.incometaxindia.gov.in/w/section-196-76",
    "https://www.incometaxindia.gov.in/w/section-198-76",
    "https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/objective-and-scope-new-act",
  ],
}];

export type ListedEquityTaxInput = {
  acquiredOn: string;
  transferredOn: string;
  acquisitionCostRupees: string;
  saleProceedsRupees: string;
  transferExpensesRupees: string;
  sttPaidAtAcquisition: boolean;
  sttPaidAtTransfer: boolean;
  otherQualifyingAnnualLtcgRupees: string;
  fairMarketValueJan2018Rupees?: string;
  listedOnJan2018?: boolean;
};

export type ListedEquityTaxEstimate =
  | {
      status: "estimated";
      taxAct: "Income-tax Act, 1961" | "Income-tax Act, 2025";
      taxYear: string;
      holdingType: "short_term" | "long_term";
      gainRupees: string;
      taxableGainRupees: string;
      costBasisRupees: string;
      grandfatheringApplied: boolean;
      estimatedBaseIncomeTaxRupees: string;
      ruleVersion: string;
      ruleSources: string[];
      rulesReviewedOn: string;
      notices: string[];
    }
  | { status: "requires_context"; reason: string }
  | { status: "unsupported"; reason: string }
  | { status: "invalid_input"; reason: string };

function parseRupees(value: string): bigint | null {
  if (!/^\d{1,14}(?:\.\d{1,2})?$/.test(value)) return null;
  const [rupees, paise = ""] = value.split(".");
  return BigInt(rupees) * 100n + BigInt(paise.padEnd(2, "0"));
}

function formatRupees(paise: bigint): string {
  const sign = paise < 0 ? "-" : "";
  const absolute = paise < 0 ? -paise : paise;
  return `${sign}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}

export function estimateListedEquityCapitalGains(input: ListedEquityTaxInput, asOfDate = new Date().toISOString().slice(0, 10)): ListedEquityTaxEstimate {
  if (!validTaxDate(input.acquiredOn) || !validTaxDate(input.transferredOn) || input.acquiredOn > input.transferredOn) {
    return { status: "invalid_input", reason: "Enter valid acquisition and transfer dates in the correct order." };
  }
  const ruleSet = [...RULE_VERSIONS].reverse().find(({ effectiveFrom }) => input.transferredOn >= effectiveFrom);
  if (!ruleSet) {
    return { status: "unsupported", reason: "This estimator only supports transfers on or after 23 July 2024." };
  }
  const reviewExpiry = new Date(`${CURRENT_RULES_REVIEW_DATE}T00:00:00.000Z`);
  reviewExpiry.setUTCDate(reviewExpiry.getUTCDate() + 90);
  if (!validTaxDate(asOfDate) || asOfDate > reviewExpiry.toISOString().slice(0, 10)) {
    return { status: "requires_context", reason: `The listed-equity rules were last reviewed on ${CURRENT_RULES_REVIEW_DATE}. Estimates are paused after 90 days until an official-source review confirms the rules.` };
  }

  const acquisitionCost = parseRupees(input.acquisitionCostRupees);
  const saleProceeds = parseRupees(input.saleProceedsRupees);
  const transferExpenses = parseRupees(input.transferExpensesRupees);
  const otherLtcg = parseRupees(input.otherQualifyingAnnualLtcgRupees);
  if (acquisitionCost === null || saleProceeds === null || transferExpenses === null || otherLtcg === null) {
    return { status: "invalid_input", reason: "Enter non-negative amounts with no more than two decimal places." };
  }
  if (transferExpenses > saleProceeds) {
    return { status: "invalid_input", reason: "Check the sale expenses and annual capital-gains amounts." };
  }

  const longTerm = listedEquityHoldingType(input.acquiredOn, input.transferredOn, ruleSet.holdingPeriodMonths) === "long_term";
  if (!input.sttPaidAtTransfer || (longTerm && !input.sttPaidAtAcquisition)) {
    return {
      status: "requires_context",
      reason: "The special listed-equity tax treatment depends on STT conditions and can have exceptions. Confirm eligibility from your contract notes or with a tax professional.",
    };
  }

  const grandfatheringApplied = longTerm && input.acquiredOn < GRANDFATHERING_CUTOFF;
  let costBasis = acquisitionCost;
  if (grandfatheringApplied) {
    if (!input.listedOnJan2018) return { status: "requires_context",
      reason: "For shares acquired before 1 February 2018, confirm listing and the qualifying fair market value, and check corporate actions or special acquisition history. Other cases need individual review." };
    const fairMarketValue = parseRupees(input.fairMarketValueJan2018Rupees ?? "");
    if (fairMarketValue === null || fairMarketValue === 0n) return { status: "invalid_input",
      reason: "Enter the positive qualifying 31 January 2018 fair market value for all shares sold." };
    const cappedFairMarketValue = fairMarketValue < saleProceeds ? fairMarketValue : saleProceeds;
    costBasis = acquisitionCost > cappedFairMarketValue ? acquisitionCost : cappedFairMarketValue;
  }

  const adjustedGain = saleProceeds - costBasis - transferExpenses;
  let taxableGain = adjustedGain > 0n ? adjustedGain : 0n;
  if (longTerm && adjustedGain > 0n) {
    const taxableCombined = adjustedGain + otherLtcg > ruleSet.annualLongTermThresholdPaise
      ? adjustedGain + otherLtcg - ruleSet.annualLongTermThresholdPaise
      : 0n;
    const taxableOther = otherLtcg > ruleSet.annualLongTermThresholdPaise
      ? otherLtcg - ruleSet.annualLongTermThresholdPaise
      : 0n;
    taxableGain = taxableCombined - taxableOther;
  }
  const rateBasisPoints = longTerm ? ruleSet.longTermRateBasisPoints : ruleSet.shortTermRateBasisPoints;
  const baseTax = (taxableGain * rateBasisPoints + 5_000n) / 10_000n;
  const year = Number(input.transferredOn.slice(0, 4)) - (input.transferredOn.slice(5, 7) < "04" ? 1 : 0);
  const taxAct = input.transferredOn >= NEW_ACT_START_DATE ? "Income-tax Act, 2025" : "Income-tax Act, 1961";

  return {
    status: "estimated",
    taxAct,
    taxYear: taxAct === "Income-tax Act, 2025" ? `Tax Year ${year}-${String(year + 1).slice(-2)}` : `FY ${year}-${String(year + 1).slice(-2)} / AY ${year + 1}-${String(year + 2).slice(-2)}`,
    holdingType: longTerm ? "long_term" : "short_term",
    gainRupees: formatRupees(adjustedGain),
    taxableGainRupees: formatRupees(taxableGain),
    costBasisRupees: formatRupees(costBasis),
    grandfatheringApplied,
    estimatedBaseIncomeTaxRupees: formatRupees(baseTax),
    ruleVersion: ruleSet.version,
    ruleSources: grandfatheringApplied ? [...ruleSet.sources, taxAct === "Income-tax Act, 2025"
      ? GRANDFATHERING_2025_SOURCE : GRANDFATHERING_1961_SOURCE] : ruleSet.sources,
    rulesReviewedOn: CURRENT_RULES_REVIEW_DATE,
    notices: [
      "This estimates the special-rate income-tax component only. It excludes tax on other income, basic-exemption adjustments, surcharge, cess, rebates, losses, credits, and filing-specific adjustments.",
      "The ₹1,25,000 Section 198/112A threshold is aggregate across qualifying listed-equity gains for the tax year; include your other qualifying gains above.",
      "This is not a TDS or broker-deduction estimate. STT and broker charges are separate and should be checked against your contract note.",
      ...(grandfatheringApplied ? ["For a share acquired before February 2018, the cost used here is the higher of purchase cost and the lower of qualifying 31 January 2018 fair market value and sale consideration. Verify historical price evidence and corporate actions before filing."] : []),
    ],
  };
}
