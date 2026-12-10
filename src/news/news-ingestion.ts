export type NewsRights = {
  agreementId: string;
  provider: string;
  verifiedBy: string | null;
  verifiedAt: string | null;
  activeFrom: string;
  expiresOn: string | null;
  storeMetadata: boolean;
  displayHeadline: boolean;
  summarize: boolean;
  retainDays: number | null;
};

export type NewsArticleInput = {
  providerArticleId: string;
  canonicalUrl: string;
  headline: string;
  publisher: string;
  publishedAt: string;
  language: string;
};

export type NewsArticle = NewsArticleInput & {
  sourceId: string;
  sourceVersion: string;
  ingestedAt: string;
};

export type NewsProvider = {
  readonly providerId: string;
  fetchArticles(input: { since: string; until: string }): Promise<{
    sourceVersion: string;
    retrievedAt: string;
    articles: NewsArticleInput[];
  }>;
};

function isoTimestamp(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}

function isoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function checkNewsRights(rights: NewsRights | null, asOf: string) {
  if (!rights?.agreementId.trim() || !rights.provider.trim() || !rights.verifiedBy?.trim() || !rights.verifiedAt || !isoTimestamp(rights.verifiedAt)) {
    return { allowed: false as const, reason: "No verified news agreement is configured." };
  }
  if (!isoDate(asOf) || !isoDate(rights.activeFrom) || (rights.expiresOn !== null && !isoDate(rights.expiresOn)) ||
      asOf < rights.activeFrom || (rights.expiresOn !== null && asOf > rights.expiresOn)) {
    return { allowed: false as const, reason: "The news agreement is not active." };
  }
  if (!rights.storeMetadata || !rights.displayHeadline) {
    return { allowed: false as const, reason: "The agreement does not permit storage and headline display." };
  }
  if (rights.retainDays !== null && (!Number.isInteger(rights.retainDays) || rights.retainDays < 1)) {
    return { allowed: false as const, reason: "The agreement has an invalid retention period." };
  }
  return { allowed: true as const };
}

export function normalizeNewsBatch(input: NewsArticleInput[], source: { sourceId: string; sourceVersion: string; ingestedAt: string }) {
  if (!source.sourceId.trim() || !source.sourceVersion.trim() || !isoTimestamp(source.ingestedAt)) {
    return { ok: false as const, errors: [{ row: 0, code: "invalid_source_provenance" }] };
  }
  if (!Array.isArray(input)) return { ok: false as const, errors: [{ row: 0, code: "invalid_batch" }] };
  const errors: Array<{ row: number; code: string }> = [];
  const articles: NewsArticle[] = [];
  const seen = new Set<string>();
  input.forEach((article, index) => {
    const row = index + 1;
    let url: URL | null = null;
    try { url = new URL(article.canonicalUrl); } catch { /* invalid URL */ }
    if (!url || url.protocol !== "https:" || !url.hostname.includes(".") || url.username || url.password) errors.push({ row, code: "invalid_canonical_url" });
    if (!article.providerArticleId.trim() || article.providerArticleId.length > 240) errors.push({ row, code: "invalid_provider_article_id" });
    if (!article.headline.trim() || article.headline.length > 500) errors.push({ row, code: "invalid_headline" });
    if (!article.publisher.trim() || article.publisher.length > 160) errors.push({ row, code: "invalid_publisher" });
    if (!isoTimestamp(article.publishedAt) || Date.parse(article.publishedAt) > Date.parse(source.ingestedAt)) errors.push({ row, code: "invalid_publication_time" });
    if (!/^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(article.language)) errors.push({ row, code: "invalid_language" });
    const canonicalUrl = url ? `${url.origin}${url.pathname}${url.search}` : article.canonicalUrl;
    if (seen.has(canonicalUrl)) errors.push({ row, code: "duplicate_canonical_url" });
    seen.add(canonicalUrl);
    articles.push({ ...article, canonicalUrl, sourceId: source.sourceId, sourceVersion: source.sourceVersion, ingestedAt: source.ingestedAt });
  });
  return errors.length > 0 ? { ok: false as const, errors } : { ok: true as const, articles };
}

export async function ingestNews(input: { provider: NewsProvider; rights: NewsRights | null; since: string; until: string; asOf: string }) {
  const permission = checkNewsRights(input.rights, input.asOf);
  if (!permission.allowed) return { status: "blocked" as const, reason: permission.reason };
  if (input.provider.providerId !== input.rights?.provider) {
    return { status: "blocked" as const, reason: "The news provider does not match its verified agreement." };
  }
  if (!isoTimestamp(input.since) || !isoTimestamp(input.until) || input.since > input.until) {
    return { status: "blocked" as const, reason: "News request time range is invalid." };
  }
  try {
    const response = await input.provider.fetchArticles({ since: input.since, until: input.until });
    const batch = normalizeNewsBatch(response.articles, { sourceId: input.provider.providerId, sourceVersion: response.sourceVersion, ingestedAt: response.retrievedAt });
    if (!batch.ok) return { status: "unavailable" as const, reason: "News provider response failed validation." };
    if (batch.articles.some((article) => article.publishedAt < input.since || article.publishedAt > input.until)) {
      return { status: "unavailable" as const, reason: "News provider returned articles outside the requested period." };
    }
    return { status: "ready" as const, articles: batch.articles };
  } catch {
    return { status: "unavailable" as const, reason: "News is temporarily unavailable." };
  }
}
