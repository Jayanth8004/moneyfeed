export type LiveNewsHeadline = {
  title: string;
  publisher: string;
  url: string;
  publishedAt: string;
};

function decodeXml(value: string): string {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .trim();
}

function extractTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i"));
  if (!match) return "";
  return decodeXml(match[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, "$1"));
}

export async function fetchLiveStockNews(
  companyOrSymbol: string,
  fetchImpl: typeof fetch = fetch,
  limit = 6,
): Promise<LiveNewsHeadline[]> {
  const clean = companyOrSymbol.trim();
  if (!clean) return [];
  const query = `${clean} NSE stock`;
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-IN&gl=IN&ceid=IN:en`;

  try {
    const response = await fetchImpl(url, {
      headers: { "user-agent": "Mozilla/5.0 (compatible; Moneyfeed/1.0)" },
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!response.ok) return [];
    const xml = await response.text();
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].slice(0, limit);
    const headlines: LiveNewsHeadline[] = [];

    for (const item of items) {
      const body = item[1];
      const rawTitle = extractTag(body, "title");
      const link = extractTag(body, "link");
      const pubDate = extractTag(body, "pubDate");
      const source = extractTag(body, "source") || "News";
      if (!rawTitle || !link) continue;

      // Google News titles typically end with " - Publisher"
      const suffix = ` - ${source}`;
      const title = rawTitle.endsWith(suffix) ? rawTitle.slice(0, -suffix.length).trim() : rawTitle;
      const parsedDate = Date.parse(pubDate);
      headlines.push({
        title,
        publisher: source,
        url: link,
        publishedAt: Number.isFinite(parsedDate) ? new Date(parsedDate).toISOString() : new Date().toISOString(),
      });
    }
    return headlines;
  } catch {
    return [];
  }
}
