import type { ListedEquityTaxEstimate } from "./listed-equity-estimator";

export type IncomeBracket = "under_50l" | "50l_to_1cr" | "above_1cr";

export type FullTaxBreakdown = {
  baseIncomeTaxRupees: string;
  surchargeRatePercent: number;
  surchargeRupees: string;
  cessRatePercent: number;
  cessRupees: string;
  totalEstimatedTaxRupees: string;
  effectiveTaxRatePercent: number;
  netPostTaxGainRupees: string;
  netPostTaxProceedsRupees: string;
  notes: string[];
};

export type LawfulStrategySimulationInput = {
  gainRupees: number;
  netConsiderationRupees: number;
  holdingType: "long_term" | "short_term";
  incomeBracket: IncomeBracket;
  availableStclRupees: number;
  availableLtclRupees: number;
  houseReinvestmentRupees: number;
  annualLtcgExemptionUsedElsewhereRupees: number;
  taxAct?: "Income-tax Act, 2025" | "Income-tax Act, 1961";
};

export type LawfulStrategySimulationResult = {
  taxAct: "Income-tax Act, 2025" | "Income-tax Act, 1961";
  grossGainRupees: number;
  baselineTax: {
    baseTaxRupees: number;
    surchargeRupees: number;
    cessRupees: number;
    totalTaxRupees: number;
  };
  holdingPeriodAlternative: {
    applicable: boolean;
    ltcgTotalTaxIfHeldOver12MonthsRupees: number;
    potentialTaxSavedRupees: number;
    note: string;
  };
  lossHarvestingApplied: {
    stclUsedRupees: number;
    ltclUsedRupees: number;
    gainAfterLossesRupees: number;
    note: string;
  };
  exemptionHarvestingApplied: {
    annualExemptionAvailableRupees: number;
    exemptionAppliedRupees: number;
    note: string;
  };
  reinvestmentReliefApplied: {
    sectionLabel: string;
    eligible: boolean;
    cappedReinvestmentRupees: number;
    exemptGainRupees: number;
    note: string;
  };
  postPlanningTax: {
    taxableGainAfterPlanningRupees: number;
    baseTaxRupees: number;
    surchargeRupees: number;
    cessRupees: number;
    totalTaxRupees: number;
    totalTaxSavedRupees: number;
  };
  complianceRules: string[];
};

function parsePaise(rupees: string): bigint {
  const negative = rupees.startsWith("-");
  const clean = negative ? rupees.slice(1) : rupees;
  const [whole, frac = ""] = clean.split(".");
  const val = BigInt(whole) * 100n + BigInt(frac.padEnd(2, "0"));
  return negative ? -val : val;
}

function formatPaise(paise: bigint): string {
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  return `${negative ? "-" : ""}${abs / 100n}.${String(abs % 100n).padStart(2, "0")}`;
}

export function surchargePercentForBracket(bracket: IncomeBracket): number {
  if (bracket === "50l_to_1cr") return 10;
  if (bracket === "above_1cr") return 15; // Equity capital-gains surcharge is capped at 15%.
  return 0;
}

export function computeFullTaxBreakdown(
  estimate: Extract<ListedEquityTaxEstimate, { status: "estimated" }>,
  saleProceedsRupees: string,
  transferExpensesRupees: string,
  incomeBracket: IncomeBracket,
): FullTaxBreakdown {
  const basePaise = parsePaise(estimate.estimatedBaseIncomeTaxRupees);
  const gainPaise = parsePaise(estimate.gainRupees);
  const proceedsPaise = parsePaise(saleProceedsRupees);
  const expensesPaise = parsePaise(transferExpensesRupees);

  const surchargeRate = surchargePercentForBracket(incomeBracket);
  const surchargePaise = (basePaise * BigInt(surchargeRate) + 50n) / 100n;
  const cessRate = 4;
  const cessPaise = ((basePaise + surchargePaise) * BigInt(cessRate) + 50n) / 100n;
  const totalTaxPaise = basePaise + surchargePaise + cessPaise;

  const netGainPaise = gainPaise - totalTaxPaise;
  const netProceedsPaise = proceedsPaise - expensesPaise - totalTaxPaise;

  const effectiveRate =
    gainPaise > 0n ? Number((totalTaxPaise * 10_000n) / gainPaise) / 100 : 0;

  return {
    baseIncomeTaxRupees: formatPaise(basePaise),
    surchargeRatePercent: surchargeRate,
    surchargeRupees: formatPaise(surchargePaise),
    cessRatePercent: cessRate,
    cessRupees: formatPaise(cessPaise),
    totalEstimatedTaxRupees: formatPaise(totalTaxPaise),
    effectiveTaxRatePercent: effectiveRate,
    netPostTaxGainRupees: formatPaise(netGainPaise),
    netPostTaxProceedsRupees: formatPaise(netProceedsPaise),
    notes: [
      surchargeRate === 0
        ? "0% surcharge assumed (total taxable income up to ₹50 lakh)."
        : `${surchargeRate}% surcharge applied (equity capital-gains surcharge is statutorily capped at 15%).`,
      "4% Health & Education Cess applies on base income tax plus surcharge.",
      "Basic-exemption shortfall adjustment, rebates (where ineligible for special-rate LTCG), and advance-tax interest depend on your full ITR.",
    ],
  };
}

function roundRupees(val: number): number {
  return Math.max(0, Math.round(val));
}

function calcTaxWithSurchargeAndCess(
  taxableGain: number,
  rate: number,
  surchargePct: number,
): { baseTaxRupees: number; surchargeRupees: number; cessRupees: number; totalTaxRupees: number } {
  const base = roundRupees(Math.max(0, taxableGain) * rate);
  const surcharge = roundRupees((base * surchargePct) / 100);
  const cess = roundRupees((base + surcharge) * 0.04);
  return {
    baseTaxRupees: base,
    surchargeRupees: surcharge,
    cessRupees: cess,
    totalTaxRupees: base + surcharge + cess,
  };
}

export function simulateLawfulTaxStrategies(
  input: LawfulStrategySimulationInput,
): LawfulStrategySimulationResult {
  const act = input.taxAct ?? "Income-tax Act, 2025";
  const gain = Math.max(0, Number.isFinite(input.gainRupees) ? input.gainRupees : 0);
  const netConsideration = Math.max(
    gain,
    Number.isFinite(input.netConsiderationRupees) ? input.netConsiderationRupees : gain,
  );
  const surchargePct = surchargePercentForBracket(input.incomeBracket);
  const exemptionUsedElsewhere = Math.max(0, input.annualLtcgExemptionUsedElsewhereRupees || 0);
  const annualExemptionRemaining = Math.max(0, 125_000 - exemptionUsedElsewhere);

  const baselineTaxable =
    input.holdingType === "long_term" ? Math.max(0, gain - annualExemptionRemaining) : gain;
  const baselineRate = input.holdingType === "long_term" ? 0.125 : 0.2;
  const baselineTax = calcTaxWithSurchargeAndCess(baselineTaxable, baselineRate, surchargePct);

  // Strategy 1: What if short-term shares were held > 12 months?
  const ltcgIfHeldLongTerm = calcTaxWithSurchargeAndCess(
    Math.max(0, gain - annualExemptionRemaining),
    0.125,
    surchargePct,
  );
  const holdingPeriodAlternative =
    input.holdingType === "short_term" && gain > 0
      ? {
          applicable: true,
          ltcgTotalTaxIfHeldOver12MonthsRupees: ltcgIfHeldLongTerm.totalTaxRupees,
          potentialTaxSavedRupees: Math.max(0, baselineTax.totalTaxRupees - ltcgIfHeldLongTerm.totalTaxRupees),
          note: "Holding listed equity for strictly more than 12 months moves the gain from 20% STCG to 12.5% LTCG (plus ₹1,25,000 annual exemption).",
        }
      : {
          applicable: false,
          ltcgTotalTaxIfHeldOver12MonthsRupees: baselineTax.totalTaxRupees,
          potentialTaxSavedRupees: 0,
          note: "Already qualifies as long-term (> 12 months) under listed-equity rules.",
        };

  // Strategy 2: Lawful capital loss set-off (STCL offsets STCG & LTCG; LTCL offsets LTCG only).
  const stclAvailable = Math.max(0, input.availableStclRupees || 0);
  const ltclAvailable = Math.max(0, input.availableLtclRupees || 0);
  const stclUsed = Math.min(gain, stclAvailable);
  const afterStcl = gain - stclUsed;
  const ltclUsed = input.holdingType === "long_term" ? Math.min(afterStcl, ltclAvailable) : 0;
  const gainAfterLosses = Math.max(0, afterStcl - ltclUsed);

  const lossNote =
    input.holdingType === "short_term" && ltclAvailable > 0
      ? `STCL of ₹${stclUsed.toLocaleString("en-IN")} applied. Note: Long-term capital losses (LTCL) cannot set off short-term gains under ${act === "Income-tax Act, 2025" ? "Section 108(2)" : "Section 70(3)"}.`
      : `Eligible capital loss set-off reduced gain by ₹${(stclUsed + ltclUsed).toLocaleString("en-IN")}.`;

  // Strategy 3: Residential house reinvestment relief (Sec 86 of 2025 Act / Sec 54F of 1961 Act).
  const sectionLabel =
    act === "Income-tax Act, 2025"
      ? "Section 86 (Income-tax Act, 2025)"
      : "Section 54F (Income-tax Act, 1961)";
  const maxReinvestCap = 100_000_000; // ₹10 Crore statutory cap
  const rawReinvest = Math.max(0, input.houseReinvestmentRupees || 0);
  const cappedReinvestment = Math.min(rawReinvest, netConsideration, maxReinvestCap);
  const reinvestmentEligible = input.holdingType === "long_term" && gainAfterLosses > 0 && cappedReinvestment > 0;
  const exemptGainFromHouse = reinvestmentEligible
    ? Math.min(gainAfterLosses, roundRupees((gainAfterLosses * cappedReinvestment) / netConsideration))
    : 0;

  const gainAfterReinvestment = Math.max(0, gainAfterLosses - exemptGainFromHouse);

  // Strategy 4: Annual ₹1,25,000 LTCG exemption
  const exemptionApplied =
    input.holdingType === "long_term" ? Math.min(gainAfterReinvestment, annualExemptionRemaining) : 0;
  const taxableAfterPlanning = Math.max(0, gainAfterReinvestment - exemptionApplied);

  const postPlanningNumbers = calcTaxWithSurchargeAndCess(taxableAfterPlanning, baselineRate, surchargePct);

  return {
    taxAct: act,
    grossGainRupees: gain,
    baselineTax,
    holdingPeriodAlternative,
    lossHarvestingApplied: {
      stclUsedRupees: stclUsed,
      ltclUsedRupees: ltclUsed,
      gainAfterLossesRupees: gainAfterLosses,
      note: lossNote,
    },
    exemptionHarvestingApplied: {
      annualExemptionAvailableRupees: input.holdingType === "long_term" ? annualExemptionRemaining : 0,
      exemptionAppliedRupees: exemptionApplied,
      note:
        input.holdingType === "long_term"
          ? `Up to ₹1,25,000 of LTCG per tax year is exempt under ${act === "Income-tax Act, 2025" ? "Section 198" : "Section 112A"}. Staggering redemptions across tax years uses each year's ₹1.25L threshold.`
          : "₹1,25,000 annual exemption applies only to long-term listed equity gains (> 12 months).",
    },
    reinvestmentReliefApplied: {
      sectionLabel,
      eligible: input.holdingType === "long_term",
      cappedReinvestmentRupees: input.holdingType === "long_term" ? cappedReinvestment : 0,
      exemptGainRupees: exemptGainFromHouse,
      note:
        input.holdingType === "long_term"
          ? `${sectionLabel} exempts LTCG proportionally to (Amount Reinvested ÷ Net Sale Consideration), capped at ₹10 Crore investment, when reinvested into one residential house in India within statutory timelines (or deposited in CGAS before ITR due date).`
          : `${sectionLabel} applies only to long-term capital gains; short-term gains do not qualify.`,
    },
    postPlanningTax: {
      taxableGainAfterPlanningRupees: taxableAfterPlanning,
      ...postPlanningNumbers,
      totalTaxSavedRupees: Math.max(0, baselineTax.totalTaxRupees - postPlanningNumbers.totalTaxRupees),
    },
    complianceRules: [
      "Only genuine market transactions and verified contract notes qualify — never artificial/sham loss booking or concealment.",
      "Brought-forward losses require the original tax return to have been filed within the statutory due date.",
      "Under Section 86 / 54F, you must not own more than one other residential house on the transfer date (aside from the new house), and cannot sell the new house or buy another within 3 years.",
      "Unutilized net consideration for residential construction/purchase must be parked in a Capital Gains Account Scheme (CGAS) before the ITR filing due date.",
    ],
  };
}
