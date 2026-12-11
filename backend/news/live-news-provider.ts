import { withTtlCache } from "@backend/lib/ttl-cache";
import { fetchLiveStockNews, type LiveNewsHeadline } from "@backend/news/live-rss";

export type LiveNewsProviderId = "rss_demo" | "gnews" | "newsapi" | "marketaux";

export type LiveNewsConfig = {
  provider: LiveNewsProviderId;
  apiKey?: string;
};

export type MarketNewsBucket = {
  key: "global" | "india" | "commodities";
  label: string;
  articles: LiveNewsHeadline[];
};

export function getLiveNewsConfig(env: NodeJS.ProcessEnv = process.env): LiveNewsConfig | null {
  const raw = env.NEWS_API_PROVIDER?.trim().toLowerCase();
  if (!raw) return null;
  if (raw === "rss_demo") {
    return { provider: "rss_demo" };
  }
  if (raw === "gnews" || raw === "newsapi" || raw === "marketaux") {
    const apiKey = env.NEWS_API_KEY?.trim();
    if (!apiKey) return null;
    return { provider: raw, apiKey };
  }
  return null;
}

export function createLiveNewsProvider(
  config: LiveNewsConfig,
  fetchImpl: typeof fetch = fetch,
) {
  const useCache = fetchImpl === fetch;

  async function queryNews(query: string, limit = 4): Promise<LiveNewsHeadline[]> {
    return withTtlCache(
      `news-q:${config.provider}:${limit}:${query.trim().toLowerCase()}`,
      120_000,
      useCache,
      async () => {
        if (config.provider === "rss_demo") {
          return fetchLiveStockNews(query, fetchImpl, limit);
        }

    if (config.provider === "gnews" && config.apiKey) {
      const url = `https://gnews.io/api/v4/search?q=${encodeURIComponent(query)}&lang=en&country=in&max=${limit}&apikey=${encodeURIComponent(config.apiKey)}`;
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(8_000), cache: "no-store" });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        articles?: Array<{ title?: string; url?: string; publishedAt?: string; source?: { name?: string } }>;
      };
      return (data.articles ?? [])
        .filter((a) => a.title && a.url)
        .map((a) => ({
          title: a.title!.trim(),
          publisher: a.source?.name?.trim() || "GNews",
          url: a.url!,
          publishedAt: a.publishedAt || new Date().toISOString(),
        }))
        .slice(0, limit);
    }

    if (config.provider === "newsapi" && config.apiKey) {
      const url = `https://newsapi.org/v2/everything?q=${encodeURIComponent(query)}&language=en&sortBy=publishedAt&pageSize=${limit}&apiKey=${encodeURIComponent(config.apiKey)}`;
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(8_000), cache: "no-store" });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        articles?: Array<{ title?: string; url?: string; publishedAt?: string; source?: { name?: string } }>;
      };
      return (data.articles ?? [])
        .filter((a) => a.title && a.url)
        .map((a) => ({
          title: a.title!.trim(),
          publisher: a.source?.name?.trim() || "NewsAPI",
          url: a.url!,
          publishedAt: a.publishedAt || new Date().toISOString(),
        }))
        .slice(0, limit);
    }

    if (config.provider === "marketaux" && config.apiKey) {
      const url = `https://api.marketaux.com/v1/news/all?search=${encodeURIComponent(query)}&language=en&limit=${limit}&api_token=${encodeURIComponent(config.apiKey)}`;
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(8_000), cache: "no-store" });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        data?: Array<{ title?: string; url?: string; published_at?: string; source?: string }>;
      };
      return (data.data ?? [])
        .filter((a) => a.title && a.url)
        .map((a) => ({
          title: a.title!.trim(),
          publisher: a.source?.trim() || "Marketaux",
          url: a.url!,
          publishedAt: a.published_at || new Date().toISOString(),
        }))
        .slice(0, limit);
    }

        return [];
      },
    );
  }

  async function fetchBriefing(): Promise<MarketNewsBucket[]> {
    return withTtlCache(`news-briefing:${config.provider}`, 120_000, useCache, async () => {
      const [global, india, commodities] = await Promise.all([
        queryNews("global stock market Federal Reserve equities", 3),
        queryNews("NIFTY Sensex RBI India stock market", 3),
        queryNews("gold crude oil USD INR forex", 3),
      ]);

      return [
        { key: "global", label: "GLOBAL MARKETS", articles: global },
        { key: "india", label: "INDIA & MACRO", articles: india },
        { key: "commodities", label: "COMMODITIES & FX", articles: commodities },
      ];
    });
  }

  return { config, queryNews, fetchBriefing };
}
