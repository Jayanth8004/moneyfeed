import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { newsArticle, newsEvent, newsEventEvidence, newsSource, newsStory } from "../backend/db/schema.ts";
import * as schema from "../backend/db/schema.ts";
import { runNewsIngestion } from "../backend/news/persist-news.ts";
import { purgeExpiredNews } from "../backend/news/retention.ts";

test("licensed synthetic news metadata persists with attribution and deduplicates replays", async (t) => {
  const client = new PGlite();
  t.after(() => client.close());
  const files = (await readdir(new URL("../drizzle/", import.meta.url))).filter((name) => /^\d+.*\.sql$/.test(name)).sort();
  for (const file of files) await client.exec((await readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8")).replaceAll("--> statement-breakpoint", ""));
  const database = drizzle(client, { schema });
  await database.insert(newsSource).values({ id: "synthetic-source", provider: "synthetic-provider", agreementId: "synthetic-agreement",
    storeMetadata: true, displayHeadline: true, summarize: false, activeFrom: "2026-01-01", retainDays: 30,
    verifiedBy: "synthetic-reviewer", verifiedAt: new Date("2026-01-01T00:00:00Z") });
  const request = { database, sourceId: "synthetic-source", since: "2026-12-10T00:00:00Z", until: "2026-12-10T12:00:00Z", asOf: "2026-12-10", clock: () => new Date("2026-12-10T12:00:00Z"),
    provider: { providerId: "synthetic-provider", async fetchArticles() { return { sourceVersion: "fixture-v1", retrievedAt: "2026-12-10T11:00:00Z",
      articles: [{ providerArticleId: "synthetic-article", canonicalUrl: "https://publisher.example/test", headline: "Synthetic test headline",
        publisher: "Synthetic publisher", publishedAt: "2026-12-10T10:00:00Z", language: "en" }] }; } } };
  const first = await runNewsIngestion(request);
  assert.equal(first.status, "stored");
  assert.equal(first.count, 1);
  const replay = await runNewsIngestion(request);
  assert.equal(replay.status, "stored");
  assert.equal(replay.count, 0);
  const [article] = await database.select().from(newsArticle);
  assert.equal(article.publisher, "Synthetic publisher");
  assert.equal(article.sourceId, "synthetic-source");
  await database.insert(newsSource).values({ id: "other-synthetic-source", provider: "other-synthetic-provider", agreementId: "other-synthetic-agreement",
    storeMetadata: true, displayHeadline: true, summarize: false, activeFrom: "2026-01-01", retainDays: 100,
    verifiedBy: "synthetic-reviewer", verifiedAt: new Date("2026-01-01T00:00:00Z") });
  const other = await runNewsIngestion({ ...request, sourceId: "other-synthetic-source", provider: {
    providerId: "other-synthetic-provider", async fetchArticles() { return { sourceVersion: "fixture-v1", retrievedAt: "2026-12-10T11:00:00Z",
      articles: [{ providerArticleId: "other-synthetic-article", canonicalUrl: "https://publisher.example/test", headline: "Second source headline",
        publisher: "Second synthetic publisher", publishedAt: "2026-12-10T10:00:00Z", language: "en" }] }; },
  } });
  assert.equal(other.status, "stored");
  assert.equal(other.count, 1);
  const articles = await database.select().from(newsArticle);
  assert.equal(articles.length, 2);
  assert.equal((await database.select().from(newsStory)).length, 1);
  assert.equal(articles[0].storyId, articles[1].storyId);

  await database.insert(newsEvent).values({ id: "event-test", eventKey: "synthetic:retention", title: "Synthetic event", category: "company",
    region: "India", publishedAt: new Date("2026-12-10T11:00:00Z"), direction: "unknown", explanation: "Synthetic only." });
  await database.insert(newsEventEvidence).values({ id: "evidence-test", eventId: "event-test", articleId: article.id,
    evidenceKind: "reported_fact", claim: "Synthetic source evidence." });
  const cleaned = await purgeExpiredNews(database, new Date("2027-01-20T12:00:00Z"));
  assert.deepEqual(cleaned, { articles: 1, events: 1 });
  assert.equal((await database.select().from(newsArticle)).length, 1);
  assert.equal((await database.select().from(newsEvent)).length, 0);
  assert.equal((await database.select().from(newsStory)).length, 1);
});
