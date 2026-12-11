import { and, eq, inArray, lt, sql } from "drizzle-orm";
import type { db } from "@backend/db";
import { newsArticle, newsEvent, newsEventEvidence, newsSource } from "@backend/db/schema";

type Database = NonNullable<typeof db>;

export async function purgeExpiredNews(database: Database, asOf: Date): Promise<{ articles: number; events: number }> {
  if (!Number.isFinite(asOf.valueOf())) throw new Error("A valid retention cutoff is required.");
  const sources = await database.select({ id: newsSource.id, retainDays: newsSource.retainDays }).from(newsSource);
  let articlesRemoved = 0;
  let eventsRemoved = 0;
  for (const source of sources) {
    if (source.retainDays === null) continue;
    const cutoff = new Date(asOf.getTime() - source.retainDays * 86_400_000);
    const removed = await database.transaction(async (transaction) => {
      const expired = await transaction.select({ id: newsArticle.id }).from(newsArticle)
        .where(and(eq(newsArticle.sourceId, source.id), lt(newsArticle.ingestedAt, cutoff)));
      if (expired.length === 0) return { articles: 0, events: 0 };
      const articleIds = expired.map(({ id }) => id);
      const evidence = await transaction.select({ eventId: newsEventEvidence.eventId }).from(newsEventEvidence)
        .where(inArray(newsEventEvidence.articleId, articleIds));
      const eventIds = [...new Set(evidence.map(({ eventId }) => eventId))];
      if (eventIds.length) await transaction.delete(newsEvent).where(inArray(newsEvent.id, eventIds));
      await transaction.delete(newsArticle).where(inArray(newsArticle.id, articleIds));
      await transaction.execute(sql`DELETE FROM news_story WHERE NOT EXISTS (SELECT 1 FROM news_article WHERE news_article.story_id = news_story.id)`);
      return { articles: articleIds.length, events: eventIds.length };
    });
    articlesRemoved += removed.articles;
    eventsRemoved += removed.events;
  }
  return { articles: articlesRemoved, events: eventsRemoved };
}
