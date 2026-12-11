import assert from "node:assert/strict";
import { test } from "node:test";
import { createLiveMarketProvider, getLiveProviderConfig } from "../backend/market/live-provider.ts";

test("getLiveProviderConfig fails closed without configuration or required API key", () => {
  assert.equal(getLiveProviderConfig({}), null);
  assert.equal(getLiveProviderConfig({ MARKET_DATA_PROVIDER: "twelvedata" }), null);
  assert.equal(getLiveProviderConfig({ MARKET_DATA_PROVIDER: "indianapi" }), null);
  assert.deepEqual(getLiveProviderConfig({ MARKET_DATA_PROVIDER: "yahoo_demo" }), { provider: "yahoo_demo" });
  assert.deepEqual(getLiveProviderConfig({ MARKET_DATA_PROVIDER: "yfinance" }), { provider: "yfinance" });
  assert.deepEqual(
    getLiveProviderConfig({ MARKET_DATA_PROVIDER: "twelvedata", MARKET_DATA_API_KEY: "test-key" }),
    { provider: "twelvedata", apiKey: "test-key" },
  );
});

test("yahoo_demo provider searches NSE equities and returns validated total-return daily bars", async () => {
  const mockFetch = async (url) => {
    const target = String(url);
    if (target.includes("/v1/finance/search")) {
      return new Response(
        JSON.stringify({
          quotes: [
            {
              exchange: "NSI",
              quoteType: "EQUITY",
              symbol: "RELIANCE.NS",
              longname: "Reliance Industries Limited",
              sector: "Energy",
              industry: "Oil & Gas",
            },
            {
              exchange: "NMS",
              quoteType: "EQUITY",
              symbol: "AAPL",
              longname: "Apple Inc.",
            },
          ],
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        chart: {
          result: [
            {
              meta: {
                symbol: "RELIANCE.NS",
                regularMarketPrice: 1285.5,
                chartPreviousClose: 1270.0,
                regularMarketDayHigh: 1290,
                regularMarketDayLow: 1268,
                regularMarketVolume: 5000000,
                fiftyTwoWeekHigh: 1500,
                fiftyTwoWeekLow: 1100,
                marketState: "REGULAR",
                regularMarketTime: 1797000000,
              },
              timestamp: [1796800000, 1796886400, 1796972800],
              indicators: {
                quote: [
                  {
                    open: [1260, 1265, 1272],
                    high: [1270, 1275, 1290],
                    low: [1255, 1260, 1268],
                    close: [1266, 1270, 1285.5],
                    volume: [4100000, 4200000, 5000000],
                  },
                ],
                adjclose: [{ adjclose: [1266, 1270, 1285.5] }],
              },
            },
          ],
        },
      }),
      { status: 200 },
    );
  };

  const provider = createLiveMarketProvider(
    { provider: "yahoo_demo" },
    mockFetch,
    () => new Date("2026-12-11T10:00:00Z"),
  );

  const matches = await provider.searchSecurities("RELIANCE");
  assert.equal(matches.length, 1);
  assert.equal(matches[0].symbol, "RELIANCE");
  assert.equal(matches[0].sector, "Energy");
  assert.equal(matches[0].isDemoMode, true);

  const bundle = await provider.fetchLiveHistoryAndQuote("RELIANCE", "1y");
  assert.equal(bundle.quote.symbol, "RELIANCE");
  assert.equal(bundle.quote.price, 1285.5);
  assert.equal(bundle.quote.currency, "INR");
  assert.equal(bundle.bars.length, 3);
  assert.equal(bundle.bars[0].adjustmentBasis, "total_return");
});
