export const EVENT_CATEGORIES = ["company", "earnings", "merger_acquisition", "regulation", "government_policy", "central_bank", "inflation", "employment", "gdp", "trade", "tariffs", "sanctions", "geopolitics", "supply_chain", "crude_oil", "natural_gas", "gold", "metals", "currency", "technology", "sector"] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];
export type EvidenceKind = "reported_fact" | "model_inference" | "analyst_explanation";
export type ImpactDirection = "positive" | "negative" | "mixed" | "unknown";

export type EventEvidence = {
  articleId: string;
  evidenceUrl: string;
  evidenceKind: EvidenceKind;
  claim: string;
};

export type NewsEventInput = {
  eventKey: string;
  title: string;
  category: EventCategory;
  region: string;
  eventAt: string | null;
  publishedAt: string;
  direction: ImpactDirection;
  explanation: string;
  evidence: EventEvidence[];
};

export function validateEvent(event: NewsEventInput, knownArticles: Map<string, { canonicalUrl: string; publishedAt: string }>) {
  const errors: string[] = [];
  if (!/^[a-z0-9][a-z0-9._:-]{0,119}$/.test(event.eventKey)) errors.push("invalid_event_key");
  if (!event.title.trim() || event.title.length > 300) errors.push("invalid_title");
  if (!(EVENT_CATEGORIES as readonly string[]).includes(event.category)) errors.push("invalid_category");
  if (!event.region.trim() || event.region.length > 120) errors.push("invalid_region");
  if (!validTime(event.publishedAt)) errors.push("invalid_publication_time");
  if (event.eventAt !== null && !validTime(event.eventAt)) errors.push("invalid_event_time");
  if (!(["positive", "negative", "mixed", "unknown"] as string[]).includes(event.direction)) errors.push("invalid_direction");
  if (!event.explanation.trim() || event.explanation.length > 2000) errors.push("invalid_explanation");
  if (!Array.isArray(event.evidence) || event.evidence.length === 0) errors.push("missing_evidence");
  const seen = new Set<string>();
  for (const item of event.evidence ?? []) {
    const article = knownArticles.get(item.articleId);
    if (!article) errors.push("unknown_article_evidence");
    else {
      try {
        if (new URL(item.evidenceUrl).href !== new URL(article.canonicalUrl).href) errors.push("evidence_url_mismatch");
      } catch { errors.push("invalid_evidence_url"); }
      if (!validTime(article.publishedAt) || (validTime(event.publishedAt) && Date.parse(article.publishedAt) > Date.parse(event.publishedAt))) errors.push("invalid_evidence_time");
    }
    if (!(["reported_fact", "model_inference", "analyst_explanation"] as string[]).includes(item.evidenceKind)) errors.push("invalid_evidence_kind");
    if (!item.claim.trim() || item.claim.length > 1000) errors.push("invalid_evidence_claim");
    try {
      const url = new URL(item.evidenceUrl);
      if (url.protocol !== "https:") errors.push("invalid_evidence_url");
    } catch { errors.push("invalid_evidence_url"); }
    if (seen.has(item.articleId)) errors.push("duplicate_event_evidence");
    seen.add(item.articleId);
  }
  return errors.length === 0 ? { ok: true as const, event } : { ok: false as const, errors: [...new Set(errors)] };
}

function validTime(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}
