import { inArray } from "drizzle-orm";
import type { db } from "@backend/db";
import { newsArticle, newsEvent, newsEventEntity, newsEventEvidence } from "@backend/db/schema";
import { validateEvent, type NewsEventInput } from "./event-intelligence";

type Database = NonNullable<typeof db>;
type EventEntityInput = { entityType: "security" | "company" | "sector" | "commodity" | "currency" | "country" | "region"; entityKey: string; entityName: string; confidence: string; provenance: string };

export async function storeSourcedEvent(input: { database: Database; event: NewsEventInput; entities?: EventEntityInput[] }) {
  try {
    return await input.database.transaction(async (transaction) => {
      const articleIds = [...new Set(input.event.evidence.map(({ articleId }) => articleId))];
      const articles = articleIds.length ? await transaction.select({ id: newsArticle.id, canonicalUrl: newsArticle.canonicalUrl, publishedAt: newsArticle.publishedAt })
        .from(newsArticle).where(inArray(newsArticle.id, articleIds)) : [];
      const known = new Map(articles.map((article) => [article.id, { canonicalUrl: article.canonicalUrl, publishedAt: article.publishedAt.toISOString() }]));
      const validation = validateEvent(input.event, known);
      if (!validation.ok) return { status: "invalid" as const, errors: validation.errors };
      for (const entity of input.entities ?? []) {
        if (!entity.entityKey.trim() || entity.entityKey.length > 160 || !entity.entityName.trim() || entity.entityName.length > 200 ||
            !entity.provenance.trim() || entity.provenance.length > 1000 || !Number.isFinite(Number(entity.confidence)) || Number(entity.confidence) < 0 || Number(entity.confidence) > 1) {
          return { status: "invalid" as const, errors: ["invalid_entity_link"] };
        }
      }

      const eventId = crypto.randomUUID();
      await transaction.insert(newsEvent).values({ id: eventId, eventKey: input.event.eventKey, title: input.event.title,
        category: input.event.category, region: input.event.region, eventAt: input.event.eventAt ? new Date(input.event.eventAt) : null,
        publishedAt: new Date(input.event.publishedAt), direction: input.event.direction, explanation: input.event.explanation });
      await transaction.insert(newsEventEvidence).values(input.event.evidence.map((item) => ({ id: crypto.randomUUID(), eventId,
        articleId: item.articleId, evidenceKind: item.evidenceKind, claim: item.claim })));
      if (input.entities?.length) await transaction.insert(newsEventEntity).values(input.entities.map((entity) => ({ id: crypto.randomUUID(), eventId,
        entityType: entity.entityType, entityKey: entity.entityKey, entityName: entity.entityName, confidence: entity.confidence, provenance: entity.provenance })));
      return { status: "stored" as const, eventId };
    });
  } catch {
    return { status: "unavailable" as const, reason: "Event storage is temporarily unavailable." };
  }
}
