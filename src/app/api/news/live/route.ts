import { db, dbReady } from "@backend/db";
import { allowPublicRequest } from "@backend/lib/api-rate-limit";
import { trustedClientAddress } from "@backend/lib/trusted-client-address";
import { createLiveNewsProvider, getLiveNewsConfig } from "@backend/news/live-news-provider";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request): Promise<Response> {
  await dbReady;
  const config = getLiveNewsConfig();
  if (!config) {
    return Response.json(
      { status: "unavailable", reason: "News feed is not configured. Set NEWS_API_PROVIDER in .env." },
      { status: 503, headers },
    );
  }

  const address = trustedClientAddress(
    request.headers,
    process.env.AUTH_CLIENT_IP_HEADER,
    process.env.NODE_ENV === "production",
  );
  const secret = process.env.BETTER_AUTH_SECRET;
  if (db) {
    if (!address || !secret || secret.length < 32) {
      return Response.json(
        { status: "unavailable", reason: "News feed is temporarily unavailable." },
        { status: 503, headers },
      );
    }
    const allowed = await allowPublicRequest(db, "news-live", address, secret, new Date(), 60);
    if (!allowed.allowed) {
      return Response.json(
        { error: "Too many news requests. Try again shortly." },
        { status: 429, headers: { ...headers, "Retry-After": String(allowed.retryAfterSeconds) } },
      );
    }
  } else if (process.env.NODE_ENV === "production") {
    return Response.json(
      { status: "unavailable", reason: "News feed is not configured for production." },
      { status: 503, headers },
    );
  }

  try {
    const provider = createLiveNewsProvider(config);
    const q = new URL(request.url).searchParams.get("q")?.trim();
    if (q) {
      const articles = await provider.queryNews(q, 6);
      return Response.json(
        {
          status: "ready",
          provider: config.provider,
          isDemoMode: config.provider === "rss_demo",
          retrievedAt: new Date().toISOString(),
          articles,
        },
        { headers },
      );
    }

    const buckets = await provider.fetchBriefing();
    return Response.json(
      {
        status: buckets.some((b) => b.articles.length > 0) ? "ready" : "unavailable",
        provider: config.provider,
        isDemoMode: config.provider === "rss_demo",
        retrievedAt: new Date().toISOString(),
        buckets,
      },
      { headers },
    );
  } catch {
    return Response.json(
      { status: "unavailable", reason: "News feed is temporarily unavailable." },
      { status: 503, headers },
    );
  }
}
