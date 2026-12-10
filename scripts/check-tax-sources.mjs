import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const baselinePath = join(root, "data", "tax-source-baseline.json");
const sources = [
  { id: "listed_equity_short_term", url: "https://www.incometaxindia.gov.in/w/section-196-76", expected: "section 196" },
  { id: "listed_equity_long_term", url: "https://www.incometaxindia.gov.in/w/section-198-76", expected: "section 198" },
  { id: "new_act_transition", url: "https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/objective-and-scope-new-act", expected: "objective and scope of the new act" },
  { id: "capital_loss_guidance", url: "https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/set-offcarry-forward-losses?mobile-app=1", expected: "set off" },
  { id: "residential_reinvestment_1961", url: "https://www.incometaxindia.gov.in/w/section-54f-43", expected: "section 54f" },
  { id: "income_tax_act_2025_index", url: "https://www.incometaxindia.gov.in/income-tax-act-202511", expected: "income-tax act, 2025" },
];

function normalizePage(html) {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[^]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function snapshot(source) {
  const response = await fetch(source.url, { signal: AbortSignal.timeout(20_000), headers: { "user-agent": "MoneyfeedTaxSourceMonitor/0.1" } });
  if (!response.ok) throw new Error(`${source.id}: official source returned HTTP ${response.status}`);
  const page = normalizePage(await response.text());
  if (page.length < 500 || !page.toLowerCase().includes(source.expected)) {
    throw new Error(`${source.id}: official source content was missing expected legal text`);
  }
  return { id: source.id, url: source.url, sha256: createHash("sha256").update(page).digest("hex") };
}

try {
  const current = await Promise.all(sources.map(snapshot));
  if (process.argv.includes("--write-baseline")) {
    await mkdir(dirname(baselinePath), { recursive: true });
    await writeFile(baselinePath, `${JSON.stringify({ reviewedOn: new Date().toISOString().slice(0, 10), sources: current }, null, 2)}\n`);
    console.log("Tax-source baseline recorded. A qualified reviewer must verify rules before changing the estimator review date.");
  } else {
    const baseline = JSON.parse(await readFile(baselinePath, "utf8"));
    const changes = current.filter((item) => !baseline.sources.some((saved) => saved.id === item.id && saved.url === item.url && saved.sha256 === item.sha256));
    if (changes.length > 0) {
      for (const item of changes) console.error(`REVIEW REQUIRED: ${item.id} changed at ${item.url}`);
      process.exitCode = 1;
    } else {
      console.log(`Official tax sources match reviewed baseline from ${baseline.reviewedOn}. This does not prove that all tax law is unchanged.`);
    }
  }
} catch (error) {
  console.error(`Tax source monitoring could not complete: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exitCode = 2;
}
