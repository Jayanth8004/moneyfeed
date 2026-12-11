import {
  ASSISTANT_TOOL_DECLARATIONS,
  executeAssistantTool,
  type ToolCitation,
  type ToolContext,
} from "@backend/assistant/tools";
import type { db } from "@backend/db";

type Database = NonNullable<typeof db>;

export type AssistantMessageTurn = {
  role: "user" | "assistant";
  content: string;
};

export type AssistantProviderConfig =
  | { kind: "gemini"; apiKey: string; model: string }
  | { kind: "openai"; apiKey: string; baseUrl: string; model: string };

export type AssistantResult =
  | {
      status: "ready";
      provider: "gemini" | "openai";
      model: string;
      reply: string;
      citations: ToolCitation[];
    }
  | { status: "unavailable"; reason: string };

const SYSTEM_PROMPT = `You are Moneyfeed AI, an evidence-first Indian NSE stock market, portfolio optimization, and Indian equity capital-gains tax research assistant.

Strict rules you must follow:
1. NEVER invent stock prices, percentages, technical indicators, portfolio holdings, or tax figures. Always call the typed tools first to retrieve real numbers.
2. Cite the exact source, provider/rule version, and as-of timestamp returned by your tools in every analytical answer.
3. If a tool returns "unavailable" or "insufficient_history", report that clearly without guessing values.
4. For portfolio analysis and optimization, clearly state historical assumptions and that outputs are research/decision-support, not guaranteed future returns or SEBI-registered investment advice.
5. For tax questions (including saving tax on ₹1 Crore or other gains), explain ONLY lawful statutory mechanisms under Indian income-tax law (e.g., holding >12 months, ₹1,25,000 annual LTCG exemption under Sec 198/112A, capital loss set-off & 8-year carry-forward under Sec 108/111, residential house reinvestment under Sec 86/54F up to ₹10 Crore cap, pre-Feb 2018 grandfathering). Strictly refuse tax evasion, concealment, or sham transactions.
6. Format INR numbers clearly using the Indian numbering system (e.g., ₹1,00,00,000) and concise markdown.`;

export function getAssistantProviderConfig(env: NodeJS.ProcessEnv = process.env): AssistantProviderConfig | null {
  const geminiKey = env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    return {
      kind: "gemini",
      apiKey: geminiKey,
      model: env.AI_MODEL?.trim() || "gemini-3-flash-preview",
    };
  }
  const openaiKey = env.OPENAI_API_KEY?.trim();
  if (openaiKey) {
    return {
      kind: "openai",
      apiKey: openaiKey,
      baseUrl: (env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/+$/, ""),
      model: env.AI_MODEL?.trim() || "gpt-4o-mini",
    };
  }
  return null;
}

export function createAssistantOrchestrator(deps: {
  config: AssistantProviderConfig | null;
  fetchImpl?: typeof fetch;
  toolRunner?: typeof executeAssistantTool;
}) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const runTool = deps.toolRunner ?? executeAssistantTool;

  async function ask(input: {
    database: Database | null;
    userId: string | null;
    history: AssistantMessageTurn[];
    question: string;
  }): Promise<AssistantResult> {
    if (!deps.config) {
      return {
        status: "unavailable",
        reason:
          "AI Assistant is not configured yet. Add GEMINI_API_KEY (or OPENAI_API_KEY) to your .env file to enable live tool-using AI responses.",
      };
    }

    const ctx: ToolContext = {
      database: input.database,
      userId: input.userId,
      citations: [],
    };

    if (deps.config.kind === "gemini") {
      return runGeminiLoop(deps.config, input.history, input.question, ctx);
    }
    return runOpenAILoop(deps.config, input.history, input.question, ctx);
  }

  async function runGeminiLoop(
    config: Extract<AssistantProviderConfig, { kind: "gemini" }>,
    history: AssistantMessageTurn[],
    question: string,
    ctx: ToolContext,
  ): Promise<AssistantResult> {
    type GeminiPart =
      | { text: string }
      | { functionCall: { name: string; args?: Record<string, unknown> } }
      | { functionResponse: { name: string; response: { result: unknown } } };
    type GeminiContent = { role: "user" | "model"; parts: GeminiPart[] };

    const contents: GeminiContent[] = [
      ...history.slice(-10).map((turn) => ({
        role: (turn.role === "assistant" ? "model" : "user") as "user" | "model",
        parts: [{ text: turn.content }],
      })),
      { role: "user", parts: [{ text: question }] },
    ];

    const fallbackModels = [...new Set([config.model, "gemini-3-flash-preview", "gemini-flash-lite-latest", "gemini-3.1-flash-lite-preview"])];
    let activeModel = fallbackModels[0];

    for (let step = 0; step < 5; step++) {
      let response: Response | null = null;
      for (const candidateModel of fallbackModels) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidateModel)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
        const res = await fetchImpl(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: AbortSignal.timeout(25_000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents,
            tools: [{ functionDeclarations: ASSISTANT_TOOL_DECLARATIONS }],
            generationConfig: { temperature: 0.2 },
          }),
        });
        response = res;
        activeModel = candidateModel;
        if (res.ok || ![404, 429, 503].includes(res.status)) break;
      }
      if (!response || !response.ok) {
        return {
          status: "unavailable",
          reason: `Gemini API returned HTTP ${response?.status ?? 503}. Check GEMINI_API_KEY and model configuration.`,
        };
      }
      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: GeminiPart[] } }>;
      };
      const parts = data.candidates?.[0]?.content?.parts ?? [];
      const calls = parts.filter(
        (part): part is { functionCall: { name: string; args?: Record<string, unknown> } } =>
          "functionCall" in part,
      );

      if (calls.length === 0) {
        const text = parts
          .filter((part): part is { text: string } => "text" in part)
          .map((part) => part.text)
          .join("\n")
          .trim();
        return {
          status: "ready",
          provider: "gemini",
          model: activeModel,
          reply: text || "No response was generated.",
          citations: ctx.citations,
        };
      }

      contents.push({ role: "model", parts });
      const toolResponses: GeminiPart[] = [];
      for (const call of calls) {
        const output = await runTool(call.functionCall.name, call.functionCall.args ?? {}, ctx);
        toolResponses.push({
          functionResponse: {
            name: call.functionCall.name,
            response: { result: output },
          },
        });
      }
      contents.push({ role: "user", parts: toolResponses });
    }

    return {
      status: "unavailable",
      reason: "The assistant exceeded the maximum tool-call steps for this question.",
    };
  }

  async function runOpenAILoop(
    config: Extract<AssistantProviderConfig, { kind: "openai" }>,
    history: AssistantMessageTurn[],
    question: string,
    ctx: ToolContext,
  ): Promise<AssistantResult> {
    type OpenAIMessage =
      | { role: "system" | "user" | "assistant"; content: string | null; tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }> }
      | { role: "tool"; tool_call_id: string; content: string };

    const messages: OpenAIMessage[] = [
      { role: "system", content: SYSTEM_PROMPT },
      ...history.slice(-10).map((turn) => ({ role: turn.role, content: turn.content })),
      { role: "user", content: question },
    ];

    const tools = ASSISTANT_TOOL_DECLARATIONS.map((decl) => ({
      type: "function" as const,
      function: decl,
    }));

    for (let step = 0; step < 5; step++) {
      const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${config.apiKey}`,
        },
        signal: AbortSignal.timeout(25_000),
        body: JSON.stringify({
          model: config.model,
          messages,
          tools,
          temperature: 0.2,
        }),
      });
      if (!response.ok) {
        return {
          status: "unavailable",
          reason: `AI provider returned HTTP ${response.status}. Check OPENAI_API_KEY and model settings.`,
        };
      }
      const data = (await response.json()) as {
        choices?: Array<{
          message?: {
            content?: string | null;
            tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
          };
        }>;
      };
      const message = data.choices?.[0]?.message;
      const toolCalls = message?.tool_calls ?? [];

      if (toolCalls.length === 0) {
        return {
          status: "ready",
          provider: "openai",
          model: config.model,
          reply: message?.content?.trim() || "No response was generated.",
          citations: ctx.citations,
        };
      }

      messages.push({
        role: "assistant",
        content: message?.content ?? null,
        tool_calls: toolCalls,
      });

      for (const call of toolCalls) {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(call.function.arguments || "{}") as Record<string, unknown>;
        } catch {
          parsedArgs = {};
        }
        const output = await runTool(call.function.name, parsedArgs, ctx);
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(output),
        });
      }
    }

    return {
      status: "unavailable",
      reason: "The assistant exceeded the maximum tool-call steps for this question.",
    };
  }

  return { ask };
}
