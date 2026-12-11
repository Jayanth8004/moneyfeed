import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { desc } from "drizzle-orm";
import type { db } from "@backend/db";
import { taxRuleSnapshot } from "@backend/db/schema";

type Database = NonNullable<typeof db>;

export type TaxPolicyCatalog = {
  catalogVersion: string;
  rulesReviewedOn: string;
  activeRuleVersion: string;
  effectiveFrom: string;
  newActTransitionDate: string;
  policies: {
    shortTermRatePercent: number;
    longTermRatePercent: number;
    annualLtcgExemptionRupees: number;
    holdingPeriodMonths: number;
    grandfatheringCutoffDate: string;
    maxEquitySurchargePercent: number;
    healthAndEducationCessPercent: number;
    residentialReinvestmentCapRupees: number;
    lossCarryForwardMaxYears: number;
  };
  sections: Array<{
    id: string;
    title: string;
    act2025: string;
    act1961: string;
    rate: string;
    summary: string;
  }>;
};

export type TaxSourceSyncReport = {
  catalog: TaxPolicyCatalog;
  monitorStatus: "verified_match" | "change_detected" | "fetch_error" | "not_checked_yet";
  checkedAt: string | null;
  baselineReviewedOn: string;
  changes: Array<{ id: string; url: string; kind: string }>;
  sourcesChecked: number;
  note: string;
};

const OFFICIAL_SOURCES = [
  { id: "listed_equity_short_term", url: "https://www.incometaxindia.gov.in/w/section-196-76", expected: "section 196" },
  { id: "listed_equity_long_term", url: "https://www.incometaxindia.gov.in/w/section-198-76", expected: "section 198" },
  { id: "new_act_transition", url: "https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/objective-and-scope-new-act", expected: "objective and scope of the new act" },
  { id: "capital_loss_guidance", url: "https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/set-offcarry-forward-losses?mobile-app=1", expected: "set off" },
  { id: "residential_reinvestment_1961", url: "https://www.incometaxindia.gov.in/w/section-54f-43", expected: "section 54f" },
  { id: "income_tax_act_2025_index", url: "https://www.incometaxindia.gov.in/income-tax-act-202511", expected: "income-tax act, 2025" },
];

function normalizeHtml(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[^]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function loadTaxPolicyCatalog(): Promise<TaxPolicyCatalog> {
  const file = join(process.cwd(), "data", "tax-rules.json");
  return JSON.parse(await readFile(file, "utf8")) as TaxPolicyCatalog;
}

export async function loadTaxBaseline(): Promise<{
  reviewedOn: string;
  sources: Array<{ id: string; url: string; sha256: string }>;
}> {
  const file = join(process.cwd(), "data", "tax-source-baseline.json");
  return JSON.parse(await readFile(file, "utf8")) as {
    reviewedOn: string;
    sources: Array<{ id: string; url: string; sha256: string }>;
  };
}

export async function getLatestTaxSyncReport(database: Database | null): Promise<TaxSourceSyncReport> {
  const [catalog, baseline] = await Promise.all([loadTaxPolicyCatalog(), loadTaxBaseline()]);
  if (database) {
    try {
      const [latest] = await database
        .select()
        .from(taxRuleSnapshot)
        .orderBy(desc(taxRuleSnapshot.checkedAt))
        .limit(1);
      if (latest) {
        const parsedChecks = JSON.parse(latest.sourceChecksJson) as {
          changes?: Array<{ id: string; url: string; kind: string }>;
          sourcesChecked?: number;
        };
        const status = latest.status as TaxSourceSyncReport["monitorStatus"];
        return {
          catalog,
          monitorStatus: status,
          checkedAt: latest.checkedAt.toISOString(),
          baselineReviewedOn: baseline.reviewedOn,
          changes: parsedChecks.changes ?? [],
          sourcesChecked: parsedChecks.sourcesChecked ?? baseline.sources.length,
          note:
            status === "verified_match"
              ? "All official Income Tax Department pages match the reviewed statutory baseline."
              : status === "change_detected"
                ? "Official Income Tax Department source text changed; qualified review required before updating statutory rates."
                : "Official source fetch encountered a temporary error; showing last reviewed statutory catalog.",
        };
      }
    } catch {
      // Fall back to baseline file state if table isn't migrated yet.
    }
  }
  return {
    catalog,
    monitorStatus: "not_checked_yet",
    checkedAt: null,
    baselineReviewedOn: baseline.reviewedOn,
    changes: [],
    sourcesChecked: baseline.sources.length,
    note: "Click 'Check official Income Tax rules' to verify live pages against the reviewed baseline.",
  };
}

export async function syncOfficialTaxSources(
  database: Database | null,
  fetchImpl: typeof fetch = fetch,
): Promise<TaxSourceSyncReport> {
  const [catalog, baseline] = await Promise.all([loadTaxPolicyCatalog(), loadTaxBaseline()]);
  const now = new Date();
  let status: "verified_match" | "change_detected" | "fetch_error" = "verified_match";
  const changes: Array<{ id: string; url: string; kind: string }> = [];
  let sourcesChecked = 0;

  try {
    const snapshots = await Promise.all(
      OFFICIAL_SOURCES.map(async (source) => {
        const response = await fetchImpl(source.url, {
          signal: AbortSignal.timeout(12_000),
          headers: { "user-agent": "MoneyfeedTaxSourceMonitor/1.0" },
        });
        if (!response.ok) {
          throw new Error(`${source.id} HTTP ${response.status}`);
        }
        const text = normalizeHtml(await response.text());
        if (text.length < 500 || !text.toLowerCase().includes(source.expected)) {
          throw new Error(`${source.id} unexpected content`);
        }
        return {
          id: source.id,
          url: source.url,
          sha256: createHash("sha256").update(text).digest("hex"),
        };
      }),
    );

    sourcesChecked = snapshots.length;
    const baselineMap = new Map(baseline.sources.map((s) => [s.id, s]));
    for (const snap of snapshots) {
      const prior = baselineMap.get(snap.id);
      if (!prior) {
        changes.push({ id: snap.id, url: snap.url, kind: "added_source" });
      } else if (prior.sha256 !== snap.sha256 || prior.url !== snap.url) {
        changes.push({ id: snap.id, url: snap.url, kind: "content_changed" });
      }
    }
    if (changes.length > 0) status = "change_detected";
  } catch {
    status = "fetch_error";
  }

  if (database) {
    try {
      await database.insert(taxRuleSnapshot).values({
        id: randomUUID(),
        ruleVersion: catalog.activeRuleVersion,
        effectiveFrom: catalog.effectiveFrom,
        reviewedOn: catalog.rulesReviewedOn,
        status,
        sourceChecksJson: JSON.stringify({ changes, sourcesChecked }),
        rulesPayloadJson: JSON.stringify(catalog),
        checkedAt: now,
      });
    } catch {
      // Non-fatal if snapshot table isn't available yet.
    }
  }

  return {
    catalog,
    monitorStatus: status,
    checkedAt: now.toISOString(),
    baselineReviewedOn: baseline.reviewedOn,
    changes,
    sourcesChecked,
    note:
      status === "verified_match"
        ? `Verified live at ${now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST: all ${sourcesChecked} official Income Tax Department pages match the current rule set.`
        : status === "change_detected"
          ? "Notice: Official Income Tax Department source text changed since last baseline review. Review required before applying statutory rate changes."
          : "Could not reach all official Income Tax Department endpoints right now; retaining reviewed statutory rules.",
  };
}
