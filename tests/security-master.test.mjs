import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeInstrumentBatch, resolveInstrument } from "../backend/market/security-master.ts";

// Synthetic TEST-ONLY fixtures. They are not NSE securities and must never be seeded into product data.
const source = { sourceId: "synthetic-test-source", sourceVersion: "fixture-v1", retrievedAt: "2026-12-10T12:00:00Z" };
const records = [
  { providerInstrumentId: "test-id-a", exchange: "nse", symbol: "tstalpha", companyName: "Synthetic Example Company", isin: "INE123456789", listingStatus: "ACTIVE", validFrom: "2024-01-01", validTo: null },
  { providerInstrumentId: "test-id-b", exchange: "NSE", symbol: "TSTBETA", companyName: "Synthetic Example Company", isin: "INE123456780", listingStatus: "ACTIVE", validFrom: "2024-01-01", validTo: null },
  { providerInstrumentId: "test-id-c", exchange: "NSE", symbol: "TSTOLD", companyName: "Synthetic Old Listing", isin: "INE123456781", listingStatus: "INACTIVE", validFrom: "2010-01-01", validTo: "2020-12-31" },
];

test("security master normalizes exchange identifiers and retains source provenance", () => {
  const result = normalizeInstrumentBatch(records, source);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.records[0].exchange, "NSE");
  assert.equal(result.records[0].symbol, "TSTALPHA");
  assert.equal(result.records[0].isin, "INE123456789");
  assert.equal(result.records[0].sourceId, source.sourceId);
  assert.equal(result.records[0].retrievedAt, source.retrievedAt);
});

test("security master rejects malformed identifiers and overlapping symbol identities", () => {
  const malformed = normalizeInstrumentBatch([
    { ...records[0], symbol: "TST/ALPHA", isin: "not-an-isin" },
  ], source);
  assert.equal(malformed.ok, false);
  if (!malformed.ok) assert.deepEqual(new Set(malformed.errors.map(({ code }) => code)), new Set(["invalid_symbol", "invalid_isin"]));

  const duplicate = normalizeInstrumentBatch([
    records[0],
    { ...records[0], providerInstrumentId: "test-id-other" },
  ], source);
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.ok(duplicate.errors.some(({ code }) => code === "overlapping_symbol_identity"));
});

test("security master permits non-overlapping symbol history and resolves by as-of date", () => {
  const history = normalizeInstrumentBatch([
    { ...records[0], symbol: "TSTPREV", validFrom: "2018-01-01", validTo: "2022-12-31" },
    { ...records[0], symbol: "TSTALPHA", validFrom: "2023-01-01", validTo: null },
  ], source);
  assert.equal(history.ok, true);
  if (!history.ok) return;
  assert.equal(resolveInstrument("TSTPREV", history.records, "2020-06-01").status, "resolved");
  assert.equal(resolveInstrument("TSTPREV", history.records, "2024-06-01").status, "not_available");
});

test("search reports ambiguous company names and never selects inactive or missing instruments", () => {
  const normalized = normalizeInstrumentBatch(records, source);
  assert.equal(normalized.ok, true);
  if (!normalized.ok) return;
  assert.equal(resolveInstrument("Synthetic Example Company", normalized.records, "2026-12-10").status, "ambiguous");
  assert.equal(resolveInstrument("TSTALPHA", normalized.records, "2026-12-10").status, "resolved");
  assert.equal(resolveInstrument("TSTOLD", normalized.records, "2026-12-10").status, "not_available");
  assert.equal(resolveInstrument("UNKNOWN", normalized.records, "2026-12-10").status, "not_available");
});
