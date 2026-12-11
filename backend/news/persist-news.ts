import { eq } from "drizzle-orm";
import type { db } from "@backend/db";
import { newsArticle, newsIngestionJob, newsSource, newsStory } from "@backend/db/schema";
import { ingestNews, type NewsProvider, type NewsRights } from "./news-ingestion";
import { purgeExpiredNews } from "./retention";

type Database = NonNullable<typeof db>;

export async function runNewsIngestion(input: {
  database: Database;
  sourceId: string;
  provider: NewsProvider;
  since: string;
  until: string;
  asOf: string;
  clock?: () => Date;
}) {
  try { await purgeExpiredNews(input.database, input.clock?.() ?? new Date()); }
  catch { return { status: "unavailable" as const, reason: "News retention cleanup is temporarily unavailable." }; }
  const [source] = await input.database.select().from(newsSource).where(eq(newsSource.id, input.sourceId)).limit(1);
  if (!source) return { status: "blocked" as const, reason: "No verified news agreement is configured." };
  const rights: NewsRights = {
    agreementId: source.agreementId, provider: source.provider, verifiedBy: source.verifiedBy,
    verifiedAt: source.verifiedAt?.toISOString() ?? null, activeFrom: source.activeFrom,
    expiresOn: source.expiresOn, storeMetadata: source.storeMetadata,
    displayHeadline: source.displayHeadline, summarize: source.summarize, retainDays: source.retainDays,
  };
  const result = await ingestNews({ ...input, rights });
  if (result.status !== "ready") return result;
  try {
    return await input.database.transaction(async (transaction) => {
      const jobId = crypto.randomUUID();
      const now = new Date();
      await transaction.insert(newsIngestionJob).values({
        id: jobId, sourceId: input.sourceId, status: "succeeded", startedAt: now, finishedAt: now,
      });
      let count = 0;
      for (const article of result.articles) {
        const [newStory] = await transaction.insert(newsStory).values({ id: crypto.randomUUID(), canonicalUrl: article.canonicalUrl })
          .onConflictDoNothing().returning({ id: newsStory.id });
        const [story] = newStory ? [newStory] : await transaction.select({ id: newsStory.id }).from(newsStory)
          .where(eq(newsStory.canonicalUrl, article.canonicalUrl)).limit(1);
        if (!story) throw new Error("News story identity could not be resolved.");
        const inserted = await transaction.insert(newsArticle).values({
          id: crypto.randomUUID(), storyId: story.id, sourceId: input.sourceId, ingestionJobId: jobId,
          providerArticleId: article.providerArticleId, canonicalUrl: article.canonicalUrl,
          headline: article.headline, publisher: article.publisher,
          publishedAt: new Date(article.publishedAt), ingestedAt: new Date(article.ingestedAt),
          language: article.language, sourceVersion: article.sourceVersion,
        }).onConflictDoNothing().returning({ id: newsArticle.id });
        count += inserted.length;
      }
      await transaction.update(newsIngestionJob).set({ recordsAccepted: count }).where(eq(newsIngestionJob.id, jobId));
      return { status: "stored" as const, count, jobId };
    });
  } catch {
    return { status: "unavailable" as const, reason: "News storage is temporarily unavailable." };
  }
}
