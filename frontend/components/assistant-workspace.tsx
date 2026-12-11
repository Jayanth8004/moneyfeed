"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Bot,
  MessageCircle,
  Newspaper,
  Plus,
  Scale,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { authClient } from "@frontend/lib/auth-client";
import { AppSidebar } from "@frontend/components/app-sidebar";
import type { ToolCitation } from "@backend/assistant/tools";
import type { AgentStageMemo, MultiAgentAnalysisResult } from "@backend/assistant/multi-agent-analyzer";

type ConversationItem = {
  id: string;
  title: string;
  updatedAt: string;
};

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: ToolCitation[];
};

function formatInr(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
}

function AgentMemoCard({
  memo,
  tone,
}: {
  memo: AgentStageMemo;
  tone?: "bull" | "bear" | "risk" | "judge";
}) {
  const borderColor =
    tone === "bull"
      ? "#16815d"
      : tone === "bear"
        ? "#b84032"
        : tone === "risk"
          ? "#996b12"
          : tone === "judge"
            ? "var(--green)"
            : undefined;

  return (
    <article className="stock-card" style={borderColor ? { borderColor } : undefined}>
      <p className="eyebrow">{memo.team.toUpperCase()}</p>
      <h3>{memo.role}</h3>
      <p style={{ marginTop: 8, fontSize: 12, color: "var(--ink)", lineHeight: 1.55 }}>{memo.summary}</p>
      {memo.bullets.length > 0 && (
        <ul className="tax-notices" style={{ marginTop: 8 }}>
          {memo.bullets.map((bullet, idx) => (
            <li key={idx}>{bullet}</li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function AssistantWorkspace({
  initialSymbol,
  initialMode,
}: {
  initialSymbol?: string;
  initialMode?: "agents" | "chat";
}) {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const [tab, setTab] = useState<"agents" | "chat">(initialMode ?? "agents");

  // Multi-Agent TradingAgents State
  const [agentSymbol, setAgentSymbol] = useState(initialSymbol ?? "RELIANCE");
  const [analyzing, setAnalyzing] = useState(false);
  const [agentResult, setAgentResult] = useState<MultiAgentAnalysisResult | null>(null);
  const [agentError, setAgentError] = useState("");

  // Conversational Assistant State
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [providerInfo, setProviderInfo] = useState<string>("");
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState(
    initialSymbol ? `Look up ${initialSymbol} live price, technical indicators, and risk context.` : "",
  );
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    const query = activeId ? `?conversationId=${encodeURIComponent(activeId)}` : "";
    void fetch(`/api/assistant${query}`, { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        setConfigured(Boolean(data.configured));
        setProviderInfo(data.provider ? `${data.provider} (${data.model})` : "");
        setConversations((data.conversations ?? []) as ConversationItem[]);
        if (activeId && Array.isArray(data.messages)) {
          setMessages(data.messages as ChatMessage[]);
        }
      })
      .catch(() => {
        // Leave state unchanged on transient network failure.
      });
    return () => {
      active = false;
    };
  }, [activeId, session?.user.id]);

  async function runAgentPipeline(symbolToRun: string) {
    const clean = symbolToRun.trim().toUpperCase();
    if (!clean) return;
    setAnalyzing(true);
    setAgentError("");
    try {
      const response = await fetch("/api/agents/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ symbol: clean }),
      });
      const body = (await response.json()) as MultiAgentAnalysisResult & { error?: string };
      if (!response.ok && body.status !== "unavailable") {
        throw new Error(body.error || "Multi-agent analysis failed.");
      }
      setAgentResult(body);
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : "Could not run agent analysis.");
    } finally {
      setAnalyzing(false);
    }
  }

  function handleAgentSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runAgentPipeline(agentSymbol);
  }

  async function sendQuestion(promptText: string) {
    const clean = promptText.trim();
    if (clean.length < 2) return;
    setSending(true);
    setNotice("");
    const optimistic: ChatMessage = {
      id: `local-${Date.now()}`,
      role: "user",
      content: clean,
    };
    setMessages((prev) => [...prev, optimistic]);
    setQuestion("");

    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: clean, conversationId: activeId }),
      });
      const data = await response.json();
      if (!response.ok || data.status !== "ready") {
        throw new Error(data.reason || data.error || "Assistant is temporarily unavailable.");
      }
      if (data.conversationId && data.conversationId !== activeId) {
        setActiveId(data.conversationId as string);
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `reply-${Date.now()}`,
          role: "assistant",
          content: data.reply as string,
          citations: (data.citations ?? []) as ToolCitation[],
        },
      ]);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not get an assistant response.");
    } finally {
      setSending(false);
    }
  }

  function handleChatSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendQuestion(question);
  }

  async function deleteConversation(id: string) {
    try {
      const response = await fetch("/api/assistant", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ conversationId: id }),
      });
      if (!response.ok) return;
      if (activeId === id) {
        setActiveId(null);
        setMessages([]);
      }
      setConversations((prev) => prev.filter((c) => c.id !== id));
    } catch {
      // Ignore transient delete error.
    }
  }

  const quickSymbols = ["RELIANCE", "TCS", "HDFCBANK", "INFY", "ICICIBANK", "SBIN"];
  const quickPrompts = [
    initialSymbol
      ? `Analyze ${initialSymbol} live quote and RSI/SMA/MACD technicals.`
      : "Look up RELIANCE and TCS live quotes and technical indicators.",
    "Optimize a moderate 3-year portfolio of RELIANCE, TCS, HDFCBANK, INFY, and ITC.",
    "Summarize my private Moneyfeed portfolios and watchlists.",
    "If I made a ₹1 Crore long-term capital gain on listed shares, how much tax applies and what lawful tax-saving options exist?",
  ];

  return (
    <div className="app-shell">
      <AppSidebar note="Multi-agent AI research grounded in live NSE quotes, technicals, and attributed news." />
      <main className="main-area">
        <header className="topbar">
          <div className="crumb">
            MoneyFeed <span style={{ color: "#c0c8c3", padding: "0 8px" }}>/</span> <strong>AI Agents &amp; Assistant</strong>
          </div>
          <div className="top-actions">
            <span className="data-source-label">
              {configured ? `AI Engine: ${providerInfo}` : "Add GEMINI_API_KEY or OPENAI_API_KEY in .env"}
            </span>
          </div>
        </header>

        <div className="content collection-content">
          <section className="welcome">
            <div>
              <p className="eyebrow">TRADINGAGENTS-INSPIRED MULTI-AGENT AI</p>
              <h1>AI Stock Analysis Committee &amp; Assistant</h1>
              <p>
                Simulates a 5-stage institutional desk (Analysts → Bull vs Bear Debate → Trader → Risk Guardian → Portfolio Judge) grounded in live NSE data.
              </p>
            </div>
          </section>

          <div className="range-tabs" role="tablist" style={{ marginBottom: 18 }}>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "agents"}
              className={`range-tab ${tab === "agents" ? "active" : ""}`}
              onClick={() => setTab("agents")}
            >
              <Bot size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />
              Multi-Agent Stock Analyzer
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "chat"}
              className={`range-tab ${tab === "chat" ? "active" : ""}`}
              onClick={() => setTab("chat")}
            >
              <MessageCircle size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />
              Tool-Using AI Chat
            </button>
          </div>

          {configured === false && (
            <div className="data-note" style={{ marginBottom: 14 }}>
              <Sparkles size={14} />
              <span>
                Add <code>GEMINI_API_KEY</code> (or <code>OPENAI_API_KEY</code>) to <code>.env</code> to run the full LLM multi-agent debate and AI chat. Market evidence, technicals, and live news still load transparently.
              </span>
            </div>
          )}

          {tab === "agents" ? (
            <>
              <form className="markets-search" onSubmit={handleAgentSubmit} style={{ marginTop: 8 }}>
                <label className="field-label">
                  NSE Symbol or ISIN to analyze
                  <input
                    required
                    value={agentSymbol}
                    onChange={(e) => setAgentSymbol(e.target.value.toUpperCase())}
                    placeholder="e.g. RELIANCE, TCS, HDFCBANK"
                  />
                </label>
                <button className="button-primary" type="submit" disabled={analyzing}>
                  <Bot size={14} />
                  {analyzing ? "Running 5-Agent Committee…" : "Run AI Agents"}
                </button>
              </form>

              <div className="quick-chip-row" style={{ marginBottom: 16 }}>
                {quickSymbols.map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    className="button-secondary"
                    disabled={analyzing}
                    onClick={() => {
                      setAgentSymbol(sym);
                      void runAgentPipeline(sym);
                    }}
                  >
                    {sym}
                  </button>
                ))}
              </div>

              {agentError && <p className="collection-notice">{agentError}</p>}

              {agentResult?.status === "unavailable" && (
                <section className="tax-result">
                  <div className="tax-context">
                    <strong>Analysis unavailable</strong>
                    <p>{agentResult.reason}</p>
                  </div>
                </section>
              )}

              {agentResult && agentResult.status !== "unavailable" && agentResult.evidence.quote && (
                <>
                  {agentResult.status === "evidence_only" && (
                    <div className="data-note" style={{ marginBottom: 14 }}>
                      <ShieldAlert size={14} />
                      <span>{agentResult.reason}</span>
                    </div>
                  )}

                  <section className="stock-card" style={{ marginBottom: 14 }}>
                    <div className="stock-price-head">
                      <div>
                        <p className="eyebrow">
                          VERIFIED MARKET EVIDENCE · {agentResult.evidence.quote.symbol}
                        </p>
                        <h2>
                          {formatInr(agentResult.evidence.quote.price)}{" "}
                          <span
                            className={`live-change-badge ${(agentResult.evidence.quote.change ?? 0) >= 0 ? "up" : "down"}`}
                            style={{ verticalAlign: "middle" }}
                          >
                            {(agentResult.evidence.quote.change ?? 0) >= 0 ? (
                              <TrendingUp size={13} />
                            ) : (
                              <TrendingDown size={13} />
                            )}
                            {agentResult.evidence.quote.changePercent != null
                              ? `${agentResult.evidence.quote.changePercent >= 0 ? "+" : ""}${agentResult.evidence.quote.changePercent.toFixed(2)}%`
                              : "—"}
                          </span>
                        </h2>
                        <p>
                          {agentResult.evidence.quote.companyName} ·{" "}
                          {agentResult.evidence.quote.sector ?? "NSE Equity"} · RSI(14):{" "}
                          {agentResult.evidence.technicals?.rsi14?.toFixed(2) ?? "—"} · 20D Vol:{" "}
                          {agentResult.evidence.technicals?.annualizedVolatility20 != null
                            ? `${(agentResult.evidence.technicals.annualizedVolatility20 * 100).toFixed(1)}%`
                            : "—"}
                        </p>
                      </div>
                      {agentResult.report && (
                        <div style={{ textAlign: "right" }}>
                          <span className="collection-private">
                            <Scale size={12} style={{ verticalAlign: "middle", marginRight: 4 }} />
                            {agentResult.report.verdict} ({agentResult.report.confidence})
                          </span>
                        </div>
                      )}
                    </div>
                  </section>

                  {agentResult.report && (
                    <>
                      <div className="stock-analysis-grid">
                        <AgentMemoCard memo={agentResult.report.technicalAnalyst} />
                        <AgentMemoCard memo={agentResult.report.newsSentimentAnalyst} />
                      </div>
                      <div className="stock-analysis-grid">
                        <AgentMemoCard memo={agentResult.report.bullResearcher} tone="bull" />
                        <AgentMemoCard memo={agentResult.report.bearResearcher} tone="bear" />
                      </div>
                      <div className="stock-analysis-grid">
                        <AgentMemoCard memo={agentResult.report.traderProposal} />
                        <AgentMemoCard memo={agentResult.report.riskGuardian} tone="risk" />
                      </div>
                      <div style={{ marginTop: 12 }}>
                        <AgentMemoCard memo={agentResult.report.portfolioJudge} tone="judge" />
                      </div>
                      {agentResult.report.invalidationTriggers.length > 0 && (
                        <section className="stock-card" style={{ marginTop: 12 }}>
                          <p className="eyebrow">THESIS INVALIDATION TRIGGERS</p>
                          <ul className="tax-notices" style={{ marginTop: 6 }}>
                            {agentResult.report.invalidationTriggers.map((t, idx) => (
                              <li key={idx}>{t}</li>
                            ))}
                          </ul>
                        </section>
                      )}
                    </>
                  )}

                  {agentResult.evidence.news.length > 0 && (
                    <section className="stock-card" style={{ marginTop: 12 }}>
                      <p className="eyebrow">
                        <Newspaper size={12} style={{ verticalAlign: "middle", marginRight: 4 }} />
                        ATTRIBUTED NSE NEWS HEADLINES FED TO AGENTS
                      </p>
                      <div className="lot-list" style={{ marginTop: 8 }}>
                        {agentResult.evidence.news.map((item, idx) => (
                          <div className="lot-row" key={idx}>
                            <div>
                              <strong>
                                <a href={item.url} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
                                  {item.title}
                                </a>
                              </strong>
                              <span>
                                {item.publisher} · {new Date(item.publishedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}
            </>
          ) : (
            <div className="assistant-layout">
              <aside className="assistant-history" aria-label="Saved conversations">
                <button
                  type="button"
                  className="button-primary"
                  style={{ width: "100%" }}
                  onClick={() => {
                    setActiveId(null);
                    setMessages([]);
                    setNotice("");
                  }}
                >
                  <Plus size={14} />
                  New conversation
                </button>
                {!sessionPending && !session ? (
                  <p className="field-help" style={{ marginTop: 12 }}>
                    <Link href="/login" style={{ color: "var(--green)", fontWeight: 700 }}>
                      Sign in
                    </Link>{" "}
                    to save conversations and inspect your private portfolios.
                  </p>
                ) : conversations.length === 0 ? (
                  <p className="field-help" style={{ marginTop: 12 }}>
                    No saved conversations yet.
                  </p>
                ) : (
                  <div className="assistant-conv-list">
                    {conversations.map((conv) => (
                      <div key={conv.id} className={`assistant-conv-item ${activeId === conv.id ? "active" : ""}`}>
                        <button
                          type="button"
                          className="assistant-conv-btn"
                          onClick={() => setActiveId(conv.id)}
                        >
                          {conv.title}
                        </button>
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`Delete conversation ${conv.title}`}
                          onClick={() => void deleteConversation(conv.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </aside>

              <section className="assistant-chat">
                <div className="quick-chip-row" style={{ marginBottom: 12 }}>
                  {quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className="button-secondary"
                      disabled={sending}
                      onClick={() => setQuestion(prompt)}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>

                <div className="assistant-messages" aria-live="polite">
                  {messages.length === 0 ? (
                    <div className="portfolio-empty" style={{ marginTop: 0 }}>
                      <div className="empty-art">
                        <MessageCircle size={20} />
                      </div>
                      <div className="empty-copy">
                        <strong>Ready for tool-grounded Q&amp;A</strong>
                        <p>
                          Ask about any NSE stock, your private portfolio, optimization, or Indian tax rules.
                        </p>
                      </div>
                    </div>
                  ) : (
                    messages.map((msg) => (
                      <article key={msg.id} className={`assistant-bubble ${msg.role}`}>
                        <div className="assistant-role">{msg.role === "user" ? "You" : "Moneyfeed AI"}</div>
                        <div className="assistant-text">{msg.content}</div>
                        {msg.citations && msg.citations.length > 0 && (
                          <div className="assistant-citations">
                            <strong>Verified tool sources</strong>
                            <ul>
                              {msg.citations.map((cite, idx) => (
                                <li key={`${cite.tool}-${idx}`}>
                                  <code>{cite.tool}</code> · {cite.summary} · {cite.source} (as of{" "}
                                  {new Date(cite.asOf).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST)
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </article>
                    ))
                  )}
                </div>

                {notice && <p className="collection-notice">{notice}</p>}

                <form className="assistant-composer" onSubmit={handleChatSubmit}>
                  <input
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="Ask about NSE stocks, portfolio optimization, or lawful tax planning…"
                    maxLength={2000}
                    disabled={sending}
                  />
                  <button className="button-primary" type="submit" disabled={sending || question.trim().length < 2}>
                    <Send size={14} />
                    {sending ? "Thinking…" : "Ask"}
                  </button>
                </form>
                <p className="field-help" style={{ marginTop: 8 }}>
                  <ShieldCheck size={12} style={{ verticalAlign: "middle", marginRight: 4 }} />
                  Every numeric claim is grounded in tool calls. Not SEBI investment advice or formal tax-filing representation.
                </p>
              </section>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
