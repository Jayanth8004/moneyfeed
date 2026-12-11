import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeStockWithAgents } from "../backend/assistant/multi-agent-analyzer.ts";
import { fetchLiveStockNews } from "../backend/news/live-rss.ts";

test("fetchLiveStockNews parses Google News RSS headlines with publisher attribution", async () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss><channel>
    <item>
      <title>Reliance Industries posts steady quarterly margin - Economic Times</title>
      <link>https://example.com/news/1</link>
      <pubDate>Fri, 11 Dec 2026 10:00:00 GMT</pubDate>
      <source url="https://economictimes.indiatimes.com">Economic Times</source>
    </item>
  </channel></rss>`;

  const items = await fetchLiveStockNews(
    "RELIANCE",
    async () => new Response(xml, { status: 200 }),
    5,
  );
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Reliance Industries posts steady quarterly margin");
  assert.equal(items[0].publisher, "Economic Times");
  assert.equal(items[0].url, "https://example.com/news/1");
});

test("analyzeStockWithAgents returns evidence_only without AI key and ready when Gemini key responds", async () => {
  const mockFetch = async (url) => {
    const target = String(url);
    if (target.includes("news.google.com")) {
      return new Response(
        `<rss><channel><item><title>TCS wins cloud contract - Mint</title><link>https://example.com/2</link><pubDate>Fri, 11 Dec 2026 09:00:00 GMT</pubDate><source>Mint</source></item></channel></rss>`,
        { status: 200 },
      );
    }
    if (target.includes("/v1/finance/search")) {
      return new Response(
        JSON.stringify({
          quotes: [{ exchange: "NSI", quoteType: "EQUITY", symbol: "TCS.NS", longname: "Tata Consultancy Services Limited", sector: "Technology" }],
        }),
        { status: 200 },
      );
    }
    if (target.includes("/v8/finance/chart")) {
      return new Response(
        JSON.stringify({
          chart: {
            result: [
              {
                meta: { symbol: "TCS.NS", regularMarketPrice: 3900, chartPreviousClose: 3850, marketState: "CLOSED" },
                timestamp: [1796800000, 1796886400, 1796972800],
                indicators: {
                  quote: [{ open: [3820, 3840, 3860], high: [3860, 3870, 3910], low: [3800, 3830, 3850], close: [3840, 3850, 3900], volume: [1000, 1100, 1200] }],
                  adjclose: [{ adjclose: [3840, 3850, 3900] }],
                },
              },
            ],
          },
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    verdict: "Hold / Neutral",
                    confidence: "Moderate",
                    technicalAnalyst: { role: "Technical Analyst", team: "Analysts", summary: "Price at ₹3,900.", bullets: ["Up 1.3%"] },
                    newsSentimentAnalyst: { role: "News & Sentiment Analyst", team: "Analysts", summary: "Contract win headline.", bullets: ["Mint report"] },
                    bullResearcher: { role: "Bull Researcher", team: "Researchers", summary: "Deal momentum.", bullets: ["Cloud demand"] },
                    bearResearcher: { role: "Bear Researcher", team: "Researchers", summary: "Short history.", bullets: ["Limited bars"] },
                    traderProposal: { role: "Trader Agent", team: "Trader", summary: "Hold current position.", bullets: ["Wait for volume"] },
                    riskGuardian: { role: "Risk Guardian", team: "Risk Management", summary: "Acceptable liquidity.", bullets: ["Check vol"] },
                    portfolioJudge: { role: "Portfolio Manager Judge", team: "Portfolio Judge", summary: "Neutral stance.", bullets: ["Balanced"] },
                    invalidationTriggers: ["Close below ₹3,750"],
                  }),
                },
              ],
            },
          },
        ],
      }),
      { status: 200 },
    );
  };

  const evidenceOnly = await analyzeStockWithAgents("TCS", {
    fetchImpl: mockFetch,
    marketConfig: { provider: "yahoo_demo" },
    aiConfig: null,
  });
  assert.equal(evidenceOnly.status, "evidence_only");
  assert.equal(evidenceOnly.evidence.quote?.symbol, "TCS");
  assert.equal(evidenceOnly.evidence.news.length, 1);

  const full = await analyzeStockWithAgents("TCS", {
    fetchImpl: mockFetch,
    marketConfig: { provider: "yahoo_demo" },
    aiConfig: { kind: "gemini", apiKey: "test-key", model: "gemini-2.5-flash" },
  });
  assert.equal(full.status, "ready");
  assert.equal(full.report?.verdict, "Hold / Neutral");
  assert.equal(full.report?.bullResearcher.role, "Bull Researcher");
});
