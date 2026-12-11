import type { LiveQuote } from "@backend/market/live-provider";
import { createLiveMarketProvider, getLiveProviderConfig } from "@backend/market/live-provider";
import { calculateTechnicalFeatures, type TechnicalFeatures } from "@backend/quant/technical-features";
import { fetchLiveStockNews, type LiveNewsHeadline } from "@backend/news/live-rss";
import { getAssistantProviderConfig, type AssistantProviderConfig } from "@backend/assistant/orchestrator";

export type AgentStageMemo = {
  role: string;
  team: "Analysts" | "Researchers" | "Trader" | "Risk Management" | "Portfolio Judge";
  summary: string;
  bullets: string[];
};

export type MultiAgentAnalysisResult = {
  status: "ready" | "evidence_only" | "unavailable";
  reason?: string;
  symbol: string;
  asOf: string;
  evidence: {
    quote: LiveQuote | null;
    technicals: TechnicalFeatures | null;
    news: LiveNewsHeadline[];
  };
  aiMeta: {
    provider: "gemini" | "openai" | null;
    model: string | null;
  };
  report: {
    verdict: "Accumulate / Bullish Tilt" | "Hold / Neutral" | "Cautious / Trim Risk" | "Insufficient Evidence";
    confidence: "High" | "Moderate" | "Low";
    technicalAnalyst: AgentStageMemo;
    newsSentimentAnalyst: AgentStageMemo;
    bullResearcher: AgentStageMemo;
    bearResearcher: AgentStageMemo;
    traderProposal: AgentStageMemo;
    riskGuardian: AgentStageMemo;
    portfolioJudge: AgentStageMemo;
    invalidationTriggers: string[];
  } | null;
};

type ParsedAgentReport = NonNullable<MultiAgentAnalysisResult["report"]>;

const AGENT_JSON_INSTRUCTION = `You are orchestrating a 5-stage TradingAgents-inspired institutional research committee for an Indian NSE stock.
You MUST ground every number in the provided JSON evidence (live quote, technical indicators, and real news headlines). Never invent prices, dates, or news events.
This is research/decision support, NOT SEBI-registered financial advice.

Return ONLY valid JSON matching this exact shape (no markdown fences):
{
  "verdict": "Accumulate / Bullish Tilt" | "Hold / Neutral" | "Cautious / Trim Risk",
  "confidence": "High" | "Moderate" | "Low",
  "technicalAnalyst": {
    "role": "Technical Analyst",
    "team": "Analysts",
    "summary": "2-sentence summary citing RSI, SMAs, MACD, drawdown, and volatility.",
    "bullets": ["point 1", "point 2", "point 3"]
  },
  "newsSentimentAnalyst": {
    "role": "News & Sentiment Analyst",
    "team": "Analysts",
    "summary": "2-sentence synthesis of the provided real headlines and market mood.",
    "bullets": ["point 1", "point 2"]
  },
  "bullResearcher": {
    "role": "Bull Researcher",
    "team": "Researchers",
    "summary": "Strongest evidence-backed upside thesis.",
    "bullets": ["catalyst 1", "catalyst 2"]
  },
  "bearResearcher": {
    "role": "Bear Researcher",
    "team": "Researchers",
    "summary": "Strongest evidence-backed downside/risk counter-thesis.",
    "bullets": ["risk 1", "risk 2"]
  },
  "traderProposal": {
    "role": "Trader Agent",
    "team": "Trader",
    "summary": "Proposed positioning stance (accumulate on dips / hold / reduce exposure) and timeframe.",
    "bullets": ["execution note 1", "execution note 2"]
  },
  "riskGuardian": {
    "role": "Risk Guardian",
    "team": "Risk Management",
    "summary": "Risk check against 20D volatility, drawdown from peak, and liquidity.",
    "bullets": ["guardrail 1", "guardrail 2"]
  },
  "portfolioJudge": {
    "role": "Portfolio Manager Judge",
    "team": "Portfolio Judge",
    "summary": "Final balanced decision memo reconciling Bull vs Bear and Risk Guardian.",
    "bullets": ["decision rationale 1", "decision rationale 2"]
  },
  "invalidationTriggers": ["specific level or condition that invalidates this thesis", "second trigger"]
}`;

function extractJsonObject(raw: string): ParsedAgentReport | null {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();
  try {
    const parsed = JSON.parse(cleaned) as ParsedAgentReport;
    if (!parsed || !parsed.technicalAnalyst || !parsed.bullResearcher || !parsed.bearResearcher || !parsed.portfolioJudge) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function callLlmForAgents(
  config: AssistantProviderConfig,
  payload: string,
  fetchImpl: typeof fetch,
): Promise<ParsedAgentReport | null> {
  if (config.kind === "gemini") {
    const models = [...new Set([config.model, "gemini-3-flash-preview", "gemini-flash-lite-latest", "gemini-3.1-flash-lite-preview"])];
    let response: Response | null = null;
    for (const candidateModel of models) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidateModel)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(30_000),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: AGENT_JSON_INSTRUCTION }] },
          contents: [{ role: "user", parts: [{ text: payload }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: "application/json",
          },
        }),
      });
      response = res;
      if (res.ok || ![404, 429, 503].includes(res.status)) break;
    }
    if (!response || !response.ok) return null;
    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    return extractJsonObject(text);
  }

  const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${config.apiKey}`,
    },
    signal: AbortSignal.timeout(30_000),
    body: JSON.stringify({
      model: config.model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: AGENT_JSON_INSTRUCTION },
        { role: "user", content: payload },
      ],
    }),
  });
  if (!response.ok) return null;
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return extractJsonObject(data.choices?.[0]?.message?.content ?? "");
}

export async function analyzeStockWithAgents(
  symbolOrIsin: string,
  deps?: {
    fetchImpl?: typeof fetch;
    aiConfig?: AssistantProviderConfig | null;
    marketConfig?: ReturnType<typeof getLiveProviderConfig>;
  },
): Promise<MultiAgentAnalysisResult> {
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const marketConfig = deps?.marketConfig !== undefined ? deps.marketConfig : getLiveProviderConfig();
  const aiConfig = deps?.aiConfig !== undefined ? deps.aiConfig : getAssistantProviderConfig();
  const asOf = new Date().toISOString();

  if (!marketConfig) {
    return {
      status: "unavailable",
      reason: "Market data provider is not configured (MARKET_DATA_PROVIDER).",
      symbol: symbolOrIsin.trim().toUpperCase(),
      asOf,
      evidence: { quote: null, technicals: null, news: [] },
      aiMeta: { provider: null, model: null },
      report: null,
    };
  }

  const market = createLiveMarketProvider(marketConfig, fetchImpl);
  let quote: LiveQuote;
  let technicals: TechnicalFeatures | null = null;
  try {
    const bundle = await market.fetchLiveHistoryAndQuote(symbolOrIsin, "1y");
    quote = bundle.quote;
    if (bundle.bars.length >= 2) {
      const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) + "T23:59:59.000Z";
      const feat = calculateTechnicalFeatures({
        bars: bundle.bars,
        cutoff: tomorrow,
        providerInstrumentId: quote.symbol,
      });
      if (feat.status === "ready") technicals = feat.features;
    }
  } catch {
    return {
      status: "unavailable",
      reason: `Could not retrieve NSE market data for ${symbolOrIsin}.`,
      symbol: symbolOrIsin.trim().toUpperCase(),
      asOf,
      evidence: { quote: null, technicals: null, news: [] },
      aiMeta: { provider: null, model: null },
      report: null,
    };
  }

  const news = await fetchLiveStockNews(quote.companyName || quote.symbol, fetchImpl, 6);

  if (!aiConfig) {
    return {
      status: "evidence_only",
      reason: "Add GEMINI_API_KEY (or OPENAI_API_KEY) in .env to run the 5-stage TradingAgents AI debate.",
      symbol: quote.symbol,
      asOf,
      evidence: { quote, technicals, news },
      aiMeta: { provider: null, model: null },
      report: null,
    };
  }

  const promptPayload = JSON.stringify({
    asOf,
    quote: {
      symbol: quote.symbol,
      companyName: quote.companyName,
      sector: quote.sector,
      industry: quote.industry,
      priceInr: quote.price,
      previousCloseInr: quote.previousClose,
      changePercent: quote.changePercent,
      dayHigh: quote.dayHigh,
      dayLow: quote.dayLow,
      fiftyTwoWeekHigh: quote.fiftyTwoWeekHigh,
      fiftyTwoWeekLow: quote.fiftyTwoWeekLow,
      volume: quote.volume,
      marketState: quote.marketState,
      provider: quote.provider,
    },
    technicals,
    recentHeadlines: news,
  });

  try {
    const report = await callLlmForAgents(aiConfig, promptPayload, fetchImpl);
    if (!report) {
      return {
        status: "evidence_only",
        reason: "AI provider could not complete the structured agent debate. Check your API key quota or model.",
        symbol: quote.symbol,
        asOf,
        evidence: { quote, technicals, news },
        aiMeta: { provider: aiConfig.kind, model: aiConfig.model },
        report: null,
      };
    }

    return {
      status: "ready",
      symbol: quote.symbol,
      asOf,
      evidence: { quote, technicals, news },
      aiMeta: { provider: aiConfig.kind, model: aiConfig.model },
      report,
    };
  } catch {
    return {
      status: "evidence_only",
      reason: "AI agent analysis timed out or failed; showing verified market evidence.",
      symbol: quote.symbol,
      asOf,
      evidence: { quote, technicals, news },
      aiMeta: { provider: aiConfig.kind, model: aiConfig.model },
      report: null,
    };
  }
}
