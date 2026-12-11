import assert from "node:assert/strict";
import { test } from "node:test";
import { createLiveNewsProvider, getLiveNewsConfig } from "../backend/news/live-news-provider.ts";

test("getLiveNewsConfig fails closed without provider or API key", () => {
  assert.equal(getLiveNewsConfig({}), null);
  assert.equal(getLiveNewsConfig({ NEWS_API_PROVIDER: "gnews" }), null);
  assert.equal(getLiveNewsConfig({ NEWS_API_PROVIDER: "marketaux" }), null);
  assert.deepEqual(getLiveNewsConfig({ NEWS_API_PROVIDER: "rss_demo" }), { provider: "rss_demo" });
  assert.deepEqual(
    getLiveNewsConfig({ NEWS_API_PROVIDER: "marketaux", NEWS_API_KEY: "test-token" }),
    { provider: "marketaux", apiKey: "test-token" },
  );
});

test("live news provider parses Marketaux and GNews responses with attribution", async () => {
  const marketaux = createLiveNewsProvider(
    { provider: "marketaux", apiKey: "test-token" },
    async () =>
      new Response(
        JSON.stringify({
          data: [
            {
              title: "Nifty 50 ends higher led by banking stocks",
              url: "https://example.com/nifty",
              published_at: "2026-12-11T10:00:00Z",
              source: "Moneycontrol",
            },
          ],
        }),
        { status: 200 },
      ),
  );
  const items = await marketaux.queryNews("NIFTY", 3);
  assert.equal(items.length, 1);
  assert.equal(items[0].publisher, "Moneycontrol");

  const gnews = createLiveNewsProvider(
    { provider: "gnews", apiKey: "test-token" },
    async () =>
      new Response(
        JSON.stringify({
          articles: [
            {
              title: "RBI holds repo rate steady",
              url: "https://example.com/rbi",
              publishedAt: "2026-12-11T09:00:00Z",
              source: { name: "LiveMint" },
            },
          ],
        }),
        { status: 200 },
      ),
  );
  const gnewsItems = await gnews.queryNews("RBI", 3);
  assert.equal(gnewsItems.length, 1);
  assert.equal(gnewsItems[0].publisher, "LiveMint");
});
