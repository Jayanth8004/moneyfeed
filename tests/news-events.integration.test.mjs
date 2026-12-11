import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../backend/db/schema.ts";
import { newsArticle, newsEvent, newsEventEntity, newsEventEvidence, newsIngestionJob, newsSource, newsStory } from "../backend/db/schema.ts";
import { storeSourcedEvent } from "../backend/news/persist-event.ts";

async function databaseForTest() {
  const client = new PGlite();
  const migrations = (await readdir(new URL("../drizzle/", import.meta.url))).filter((name) => /^\d+.*\.sql$/.test(name)).sort();
  for (const migration of migrations) await client.exec((await readFile(new URL(`../drizzle/${migration}`, import.meta.url), "utf8")).replaceAll("--> statement-breakpoint", ""));
  return { client, database: drizzle(client, { schema }) };
}

test("sourced events persist evidence and entity links against licensed article records", async (t) => {
  const { client, database } = await databaseForTest();
  t.after(() => client.close());
  await database.insert(newsSource).values({ id: "source-test", provider: "synthetic", agreementId: "agreement-test", storeMetadata: true,
    displayHeadline: true, summarize: false, activeFrom: "2026-01-01", verifiedBy: "reviewer", verifiedAt: new Date("2026-01-01T00:00:00Z") });
  await database.insert(newsIngestionJob).values({ id: "job-test", sourceId: "source-test", status: "succeeded", startedAt: new Date("2026-12-10T10:00:00Z"), finishedAt: new Date("2026-12-10T10:00:01Z"), recordsAccepted: 1 });
  await database.insert(newsStory).values({ id: "story-test", canonicalUrl: "https://publisher.example/story" });
  await database.insert(newsArticle).values({ id: "article-test", storyId: "story-test", sourceId: "source-test", ingestionJobId: "job-test",
    providerArticleId: "provider-article-test", canonicalUrl: "https://publisher.example/story", headline: "Synthetic story", publisher: "Synthetic publisher",
    publishedAt: new Date("2026-12-10T09:00:00Z"), ingestedAt: new Date("2026-12-10T10:00:00Z"), language: "en", sourceVersion: "fixture-v1" });
  await database.insert(newsStory).values({ id: "story-two-test", canonicalUrl: "https://publisher.example/second" });
  await database.insert(newsArticle).values({ id: "article-two-test", storyId: "story-two-test", sourceId: "source-test", ingestionJobId: "job-test",
    providerArticleId: "provider-article-two-test", canonicalUrl: "https://publisher.example/second", headline: "Second synthetic story", publisher: "Synthetic publisher",
    publishedAt: new Date("2026-12-10T09:10:00Z"), ingestedAt: new Date("2026-12-10T10:00:00Z"), language: "en", sourceVersion: "fixture-v1" });
  const event = { eventKey: "fixture:event:1", title: "Synthetic policy event", category: "government_policy", region: "India",
    eventAt: "2026-12-10T08:00:00Z", publishedAt: "2026-12-10T09:30:00Z", direction: "unknown", explanation: "Impact has not been assessed.",
    evidence: [{ articleId: "article-test", evidenceUrl: "https://publisher.example/story", evidenceKind: "reported_fact", claim: "The synthetic article reports an announcement." },
      { articleId: "article-two-test", evidenceUrl: "https://publisher.example/second", evidenceKind: "analyst_explanation", claim: "A second synthetic article supplies context." }] };
  const result = await storeSourcedEvent({ database, event, entities: [{ entityType: "country", entityKey: "IN", entityName: "India", confidence: "0.95", provenance: "Explicitly named in synthetic article." }] });
  assert.equal(result.status, "stored");
  assert.equal((await database.select().from(newsEvent)).length, 1);
  assert.equal((await database.select().from(newsEventEvidence)).length, 2);
  assert.equal((await database.select().from(newsEventEntity)).length, 1);
});

test("event validation rejects unknown or mismatched article evidence", async (t) => {
  const { client, database } = await databaseForTest();
  t.after(() => client.close());
  const event = { eventKey: "fixture:event:missing", title: "Synthetic event", category: "company", region: "India", eventAt: null,
    publishedAt: "2026-12-10T09:30:00Z", direction: "unknown", explanation: "Synthetic only.", evidence: [{ articleId: "missing", evidenceUrl: "https://example.org/a", evidenceKind: "reported_fact", claim: "Synthetic." }] };
  const result = await storeSourcedEvent({ database, event });
  assert.equal(result.status, "invalid");
  if (result.status === "invalid") assert.ok(result.errors.includes("unknown_article_evidence"));
  assert.equal((await database.select().from(newsEvent)).length, 0);
});
