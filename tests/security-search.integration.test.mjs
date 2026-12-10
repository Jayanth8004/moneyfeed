import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../src/db/schema.ts";
import { marketDataSource, security, securityMasterHistory } from "../src/db/schema.ts";
import { createSecuritySearchApi } from "../src/lib/security-search-api.ts";

const now = new Date("2026-12-11T10:00:00Z");
const request = (q) => new Request(`https://moneyfeed.example/api/markets/search?q=${encodeURIComponent(q)}`);

async function setup() {
  const client = new PGlite();
  const files = (await readdir(new URL("../drizzle/", import.meta.url)))
    .filter((name) => /^\d+.*\.sql$/.test(name)).sort();
  for (const file of files) await client.exec((await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8"))
    .replaceAll("--> statement-breakpoint", ""));
  const database = drizzle(client, { schema });
  const api = createSecuritySearchApi({ database, now: () => now });
  return { client, database, api };
}

async function source(database, overrides = {}) {
  await database.insert(marketDataSource).values({ id: "source-test", provider: "synthetic-test-provider",
    agreementId: "synthetic-test-agreement", exchanges: ["NSE"], permittedFields: ["security_master"],
    displayToUsers: true, redistribution: true, historicalResearch: false, modelTraining: false,
    effectiveFrom: "2026-01-01", expiresOn: "2026-12-31", verifiedBy: "test-only-reviewer",
    verifiedAt: new Date("2026-12-01T00:00:00Z"), ...overrides });
}

async function identity(database, overrides = {}) {
  const id = overrides.securityId ?? "security-test";
  await database.insert(security).values({ id, exchange: "NSE" }).onConflictDoNothing();
  await database.insert(securityMasterHistory).values({ id: overrides.id ?? `history-${id}`,
    securityId: id, sourceId: "source-test", providerInstrumentId: overrides.providerInstrumentId ?? id,
    symbol: "TESTCO", companyName: "Synthetic Test Company", isin: "INE123456789",
    listingStatus: "ACTIVE", validFrom: "2026-01-01", sourceVersion: "test-v1",
    retrievedAt: new Date("2026-12-10T10:00:00Z"), ...overrides });
}

test("public search fails closed without verified security-master display rights", async (t) => {
  const { client, database, api } = await setup();
  t.after(() => client.close());
  assert.equal((await api.GET(request("TESTCO"))).status, 503);
  await source(database, { redistribution: false });
  await identity(database);
  assert.equal((await api.GET(request("TESTCO"))).status, 503);
  assert.equal((await api.GET(request("T"))).status, 400);
});

test("licensed search returns only fresh active point-in-time identities with provenance", async (t) => {
  const { client, database, api } = await setup();
  t.after(() => client.close());
  await source(database);
  await identity(database);
  await identity(database, { id: "history-two", securityId: "security-two", providerInstrumentId: "provider-two",
    symbol: "TESTTWO", companyName: "Synthetic Test Two", isin: "INE987654321" });
  await identity(database, { id: "history-inactive", securityId: "security-inactive", providerInstrumentId: "provider-inactive",
    symbol: "OLDCO", companyName: "Synthetic Old Company", isin: "INE111111111", listingStatus: "INACTIVE" });
  await identity(database, { id: "history-stale", securityId: "security-stale", providerInstrumentId: "provider-stale",
    symbol: "STALECO", companyName: "Synthetic Stale Company", isin: "INE222222222",
    retrievedAt: new Date("2026-11-20T10:00:00Z") });
  const exact = await api.GET(request("testco"));
  assert.equal(exact.status, 200);
  const result = await exact.json();
  assert.equal(result.coverage, "verified_provider_records");
  assert.deepEqual(result.matches.map((item) => item.symbol), ["TESTCO"]);
  assert.equal(result.matches[0].provider, "synthetic-test-provider");
  assert.equal(result.matches[0].retrievedAt, "2026-12-10T10:00:00.000Z");
  assert.deepEqual((await (await api.GET(request("Synthetic Test"))).json()).matches.map((item) => item.symbol),
    ["TESTCO", "TESTTWO"]);
  assert.deepEqual((await (await api.GET(request("OLDCO"))).json()).matches, []);
  assert.deepEqual((await (await api.GET(request("STALECO"))).json()).matches, []);
});

test("search refuses a stale or contradictory master", async (t) => {
  const { client, database, api } = await setup();
  t.after(() => client.close());
  await source(database);
  await identity(database, { retrievedAt: new Date("2026-11-20T10:00:00Z") });
  assert.equal((await api.GET(request("TESTCO"))).status, 503);
  await client.query("UPDATE security_master_history SET retrieved_at = $1 WHERE id = $2",
    ["2026-12-10T10:00:00Z", "history-security-test"]);
  await identity(database, { id: "history-fresh", securityId: "security-test",
    providerInstrumentId: "provider-fresh", symbol: "TESTCO", companyName: "Different Test Name" });
  assert.equal((await api.GET(request("TESTCO"))).status, 503);
});
