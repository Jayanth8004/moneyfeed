import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../backend/db/schema.ts";
import { marketDataSource, security, securityMasterHistory } from "../backend/db/schema.ts";
import { createSecuritySearchApi } from "../backend/lib/security-search-api.ts";
import { rateLimit } from "../backend/db/schema.ts";
import { purgeExpiredPublicRateLimits } from "../backend/lib/api-rate-limit.ts";

const now = new Date("2026-12-11T10:00:00Z");
const request = (q, address = "203.0.113.1") => new Request(`https://moneyfeed.example/api/markets/search?q=${encodeURIComponent(q)}`,
  { headers: { "x-test-client-address": address } });

async function setup() {
  const client = new PGlite();
  const files = (await readdir(new URL("../drizzle/", import.meta.url)))
    .filter((name) => /^\d+.*\.sql$/.test(name)).sort();
  for (const file of files) await client.exec((await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8"))
    .replaceAll("--> statement-breakpoint", ""));
  const database = drizzle(client, { schema });
  const api = createSecuritySearchApi({ database, now: () => now,
    rateLimitSecret: "synthetic-test-only-rate-limit-secret-32-characters", maxRequests: 30,
    clientAddress: (incoming) => incoming.headers.get("x-test-client-address") });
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

test("public search enforces a database-backed per-client limit without sharing counters", async (t) => {
  const { client, database } = await setup();
  t.after(() => client.close());
  await source(database);
  await identity(database);
  const api = createSecuritySearchApi({ database, now: () => now,
    rateLimitSecret: "synthetic-test-only-rate-limit-secret-32-characters", maxRequests: 2,
    clientAddress: (incoming) => incoming.headers.get("x-test-client-address") });
  assert.equal((await api.GET(request("TESTCO"))).status, 200);
  assert.equal((await api.GET(request("TESTCO"))).status, 200);
  const limited = await api.GET(request("TESTCO"));
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "60");
  assert.equal((await api.GET(request("TESTCO", "203.0.113.2"))).status, 200);
  const later = createSecuritySearchApi({ database, now: () => new Date(now.valueOf() + 60_001),
    rateLimitSecret: "synthetic-test-only-rate-limit-secret-32-characters", maxRequests: 2,
    clientAddress: (incoming) => incoming.headers.get("x-test-client-address") });
  assert.equal((await later.GET(request("TESTCO"))).status, 200);
  const keys = (await client.query('SELECT key FROM "rateLimit"')).rows.map((row) => row.key);
  assert.equal(keys.length, 2);
  assert.ok(keys.every((key) => !key.includes("203.0.113.")));
  const noTrustedAddress = createSecuritySearchApi({ database, now: () => now,
    rateLimitSecret: "synthetic-test-only-rate-limit-secret-32-characters", clientAddress: () => null });
  assert.equal((await noTrustedAddress.GET(request("TESTCO"))).status, 503);
});

test("maintenance removes only expired Moneyfeed public counters", async (t) => {
  const { client, database } = await setup();
  t.after(() => client.close());
  await database.insert(rateLimit).values([
    { id: "old-public", key: "moneyfeed:market-search:old-digest", count: 2,
      lastRequest: now.valueOf() - 25 * 60 * 60 * 1000 },
    { id: "fresh-public", key: "moneyfeed:market-search:fresh-digest", count: 1,
      lastRequest: now.valueOf() - 23 * 60 * 60 * 1000 },
    { id: "auth-counter", key: "auth:old-counter", count: 2,
      lastRequest: now.valueOf() - 25 * 60 * 60 * 1000 },
  ]);
  await purgeExpiredPublicRateLimits(database, now);
  const keys = (await client.query('SELECT key FROM "rateLimit" ORDER BY key')).rows.map((row) => row.key);
  assert.deepEqual(keys, ["auth:old-counter", "moneyfeed:market-search:fresh-digest"]);
  await assert.rejects(purgeExpiredPublicRateLimits(database, new Date("invalid")),
    /valid retention cutoff/);
});
