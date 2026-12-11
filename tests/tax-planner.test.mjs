import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../backend/db/schema.ts";
import { estimateListedEquityCapitalGains } from "../backend/tax/listed-equity-estimator.ts";
import { computeFullTaxBreakdown, simulateLawfulTaxStrategies } from "../backend/tax/tax-planner.ts";
import { getLatestTaxSyncReport, syncOfficialTaxSources } from "../backend/tax/rule-registry.ts";

test("full tax breakdown calculates surcharge cap and 4% cess on 1 crore gain", () => {
  const estimate = estimateListedEquityCapitalGains(
    {
      acquiredOn: "2025-01-01",
      transferredOn: "2026-12-10",
      acquisitionCostRupees: "5000000.00",
      saleProceedsRupees: "15000000.00",
      transferExpensesRupees: "0.00",
      sttPaidAtAcquisition: true,
      sttPaidAtTransfer: true,
      otherQualifyingAnnualLtcgRupees: "0.00",
    },
    "2026-12-10",
  );
  assert.equal(estimate.status, "estimated");
  if (estimate.status !== "estimated") return;
  const full = computeFullTaxBreakdown(estimate, "15000000.00", "0.00", "above_1cr");
  assert.equal(full.baseIncomeTaxRupees, "1234375.00");
  assert.equal(full.surchargeRatePercent, 15);
  assert.equal(full.surchargeRupees, "185156.25");
  // 4% of (1234375 + 185156.25) = 4% of 1419531.25 = 56781.25
  assert.equal(full.cessRupees, "56781.25");
  assert.equal(full.totalEstimatedTaxRupees, "1476312.50");
});

test("lawful tax-saving simulator computes exact Section 86/54F and loss-harvesting reductions for 1 crore", () => {
  const ltcgPlan = simulateLawfulTaxStrategies({
    gainRupees: 10_000_000,
    netConsiderationRupees: 15_000_000,
    holdingType: "long_term",
    incomeBracket: "above_1cr",
    availableStclRupees: 0,
    availableLtclRupees: 0,
    houseReinvestmentRupees: 15_000_000,
    annualLtcgExemptionUsedElsewhereRupees: 0,
  });
  assert.equal(ltcgPlan.reinvestmentReliefApplied.exemptGainRupees, 10_000_000);
  assert.equal(ltcgPlan.postPlanningTax.totalTaxRupees, 0);
  assert.equal(ltcgPlan.postPlanningTax.totalTaxSavedRupees, ltcgPlan.baselineTax.totalTaxRupees);

  const stcgPlan = simulateLawfulTaxStrategies({
    gainRupees: 10_000_000,
    netConsiderationRupees: 15_000_000,
    holdingType: "short_term",
    incomeBracket: "above_1cr",
    availableStclRupees: 2_000_000,
    availableLtclRupees: 3_000_000, // LTCL cannot offset STCG
    houseReinvestmentRupees: 5_000_000, // Sec 86 cannot offset STCG
    annualLtcgExemptionUsedElsewhereRupees: 0,
  });
  assert.equal(stcgPlan.lossHarvestingApplied.stclUsedRupees, 2_000_000);
  assert.equal(stcgPlan.lossHarvestingApplied.ltclUsedRupees, 0);
  assert.equal(stcgPlan.reinvestmentReliefApplied.exemptGainRupees, 0);
  assert.ok(stcgPlan.holdingPeriodAlternative.potentialTaxSavedRupees > 0);
});

test("tax source sync records official check status in database", async (t) => {
  const client = new PGlite();
  t.after(() => client.close());
  const files = (await readdir(new URL("../drizzle/", import.meta.url)))
    .filter((name) => /^\d+.*\.sql$/.test(name))
    .sort();
  for (const file of files) {
    await client.exec(
      (await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8")).replaceAll("--> statement-breakpoint", ""),
    );
  }
  const database = drizzle(client, { schema });

  const failingFetch = async () => new Response("Not found", { status: 500 });
  const syncResult = await syncOfficialTaxSources(database, failingFetch);
  assert.equal(syncResult.monitorStatus, "fetch_error");

  const stored = await getLatestTaxSyncReport(database);
  assert.equal(stored.monitorStatus, "fetch_error");
  assert.ok(stored.checkedAt !== null);
  assert.equal(stored.catalog.policies.shortTermRatePercent, 20);
});
