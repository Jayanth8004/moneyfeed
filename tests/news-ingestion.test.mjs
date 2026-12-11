import assert from "node:assert/strict";
import { test } from "node:test";
import { checkNewsRights, ingestNews, normalizeNewsBatch } from "../backend/news/news-ingestion.ts";

// Synthetic TEST-ONLY article and rights metadata. No real news is seeded into the product.
const rights = { agreementId: "test-agreement", provider: "test-provider", verifiedBy: "test-reviewer", verifiedAt: "2026-12-01T00:00:00Z",
  activeFrom: "2026-12-01", expiresOn: "2026-12-31", storeMetadata: true, displayHeadline: true, summarize: false, retainDays: 30 };
const article = { providerArticleId: "test-article", canonicalUrl: "https://publisher.example/story#section",
  headline: "Synthetic test headline", publisher: "Synthetic publisher", publishedAt: "2026-12-10T09:00:00Z", language: "en" };
const source = { sourceId: "test-provider", sourceVersion: "fixture-v1", ingestedAt: "2026-12-10T10:00:00Z" };

test("news requires a verified agreement for storage and display", () => {
  assert.equal(checkNewsRights(null, "2026-12-10").allowed, false);
  assert.equal(checkNewsRights({ ...rights, displayHeadline: false }, "2026-12-10").allowed, false);
  assert.equal(checkNewsRights(rights, "2027-01-01").allowed, false);
  assert.equal(checkNewsRights(rights, "2026-12-10").allowed, true);
});

test("news normalization retains attribution and deduplicates canonical links", () => {
  const valid = normalizeNewsBatch([article], source);
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.articles[0].canonicalUrl, "https://publisher.example/story");
    assert.equal(valid.articles[0].sourceId, "test-provider");
  }
  const duplicate = normalizeNewsBatch([article, { ...article, providerArticleId: "test-other" }], source);
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.ok(duplicate.errors.some(({ code }) => code === "duplicate_canonical_url"));
});

test("news ingestion rejects bad source times and never exposes provider errors", async () => {
  let fetched = false;
  const provider = { providerId: "test-provider", async fetchArticles() { fetched = true; return { ...source, retrievedAt: source.ingestedAt, articles: [article] }; } };
  const blocked = await ingestNews({ provider, rights: null, since: "2026-12-10T00:00:00Z", until: "2026-12-10T10:00:00Z", asOf: "2026-12-10" });
  assert.equal(blocked.status, "blocked");
  assert.equal(fetched, false);
  const ready = await ingestNews({ provider, rights, since: "2026-12-10T00:00:00Z", until: "2026-12-10T10:00:00Z", asOf: "2026-12-10" });
  assert.equal(ready.status, "ready");
  const failed = await ingestNews({ provider: { providerId: "test-provider", async fetchArticles() { throw new Error("secret-provider-url"); } },
    rights, since: "2026-12-10T00:00:00Z", until: "2026-12-10T10:00:00Z", asOf: "2026-12-10" });
  assert.deepEqual(failed, { status: "unavailable", reason: "News is temporarily unavailable." });
});
