import type { ListedEquityTaxEstimate } from "./listed-equity-estimator";

export const CURRENT_ACT_SOURCE = "https://www.incometaxindia.gov.in/documents/20117/43006/Income-tax-Act-2025_2026_2026-08-25_10-41-45_a1d3cd_en.pdf/b6240d88-c54c-d2b6-04ee-5703d0bcde4f";
export const TRANSITION_SOURCE = "https://www.incometaxindia.gov.in/documents/81799/11848482/Updated-FQAs-on-Interplay%26Transitions.pdf";

export type PlanningGuide = {
  lossRule: string;
  reinvestmentRule: string;
  reinvestmentChecks: string[];
  sources: { label: string; url: string }[];
};

export function planListedEquityGain(estimate: ListedEquityTaxEstimate | null): PlanningGuide {
  const currentAct = estimate?.status === "estimated" && estimate.taxAct === "Income-tax Act, 2025";
  const longTermGain = estimate?.status === "estimated" && estimate.holdingType === "long_term" && !estimate.gainRupees.startsWith("-") && estimate.gainRupees !== "0.00";

  return {
    lossRule: currentAct
      ? "For this tax year, a verified short-term capital loss may be set off against capital gains of either holding type. A verified long-term capital loss may be set off only against long-term capital gains. Unused eligible losses may carry forward for up to eight tax years; check return-filing requirements and any brought-forward balance before claiming."
      : "Check documented capital losses for the same tax year and any eligible brought-forward losses. Short-term and long-term losses have different set-off rules; verify the applicable tax-year law and return history before claiming.",
    reinvestmentRule: longTermGain && currentAct
      ? "Section 86 may provide relief for an eligible individual or HUF who reinvests net consideration from a long-term asset into one residential house in India. This sale is only a candidate for review; the estimate above does not include any relief."
      : longTermGain
        ? "For this pre-April 2026 sale, Section 54F of the 1961 Act may be relevant to residential reinvestment. Confirm the applicable tax-year law and every condition before claiming."
        : "Residential reinvestment relief requires an eligible long-term gain. Calculate a supported long-term sale first to review this route.",
    reinvestmentChecks: [
      "Confirm individual or HUF status, long-term holding, and the nature of the transferred asset.",
      "Check the India house purchase/construction dates, net sale consideration invested, and other houses owned or acquired.",
      "Check whether an eligible capital-gains deposit was required by the return due date, plus the investment cap and later withdrawal conditions.",
      "Keep contract notes, acquisition records, prior returns, property documents, and deposit evidence for professional review.",
    ],
    sources: [
      { label: "2025 Act §§108, 111 and 86", url: CURRENT_ACT_SOURCE },
      { label: "Income Tax Department transition FAQ", url: TRANSITION_SOURCE },
      { label: "1961 Act §54F", url: "https://wmstatic-prd.incometaxindia.gov.in/web/guest/w/section-54f-43" },
      { label: "Return filing and loss carry-forward", url: "https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/set-offcarry-forward-losses?mobile-app=1" },
    ],
  };
}
