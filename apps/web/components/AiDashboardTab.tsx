"use client";

// Milestone 5 (AI Dashboard): the tab's whole content - chat, insight
// cards, and chart summaries. Mounted lazily by admin/page.tsx only once
// the "ai" tab is first visited (same pattern as the Staff tab), and only
// when isInTrial() is false (the trial gate itself lives in the parent, via
// the shared TrialUpgradeGate component - see accounting/page.tsx's
// precedent). The backend enforces the same trial gate independently
// (@BlockedDuringTrial), so a stale/tampered session can't bypass it - this
// is a UX nicety, not the real access control.
import { useEffect, useRef, useState } from "react";
import {
  Bot,
  Send,
  Sparkles,
  AlertCircle,
  TrendingDown,
  PackageX,
  Trophy,
  BarChart3,
  Loader2,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import Spinner from "@/components/Spinner";
import type {
  AiAskResponse,
  AiChatMessage,
  AiInsight,
  AiInsightsResponse,
  AiChartSummary,
  AiChartSummariesResponse,
  ChartSummaryKey,
} from "@/lib/types";

const SUGGESTED_QUESTIONS = [
  "What's my lowest stock item?",
  "Top 5 products this month",
  "Revenue summary for last 7 days",
  "Sales by payment method",
  "Sales by branch",
  "Staff performance this month",
];

const CHART_LABELS: Record<ChartSummaryKey, string> = {
  revenue_trend: "Revenue Trend",
  top_products: "Top Products",
  hourly_heatmap: "Hourly Sales Heatmap",
  branch_comparison: "Branch Comparison",
  payment_breakdown: "Payment Breakdown",
};

// Fixed display order - the backend returns them in Object.keys order off
// CHART_LABELS server-side, which happens to match, but this pins it
// explicitly rather than depending on that staying true.
const CHART_ORDER: ChartSummaryKey[] = [
  "revenue_trend",
  "top_products",
  "hourly_heatmap",
  "branch_comparison",
  "payment_breakdown",
];

function insightIcon(insight: AiInsight) {
  switch (insight.type) {
    case "branch_sales_drop":
      return <TrendingDown className="h-5 w-5" />;
    case "stale_products":
      return <PackageX className="h-5 w-5" />;
    case "best_sales_day":
      return <Trophy className="h-5 w-5" />;
  }
}

let messageIdCounter = 0;
function nextMessageId() {
  messageIdCounter += 1;
  return `msg-${messageIdCounter}`;
}

export default function AiDashboardTab() {
  // --- Chat state ---
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [isAsking, setIsAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const messageListRef = useRef<HTMLDivElement>(null);

  // --- Insights state ---
  const [insightsData, setInsightsData] = useState<AiInsightsResponse | null>(null);
  const [isLoadingInsights, setIsLoadingInsights] = useState(true);
  const [insightsError, setInsightsError] = useState<string | null>(null);

  // --- Chart summaries state ---
  const [chartData, setChartData] = useState<AiChartSummariesResponse | null>(null);
  const [isLoadingCharts, setIsLoadingCharts] = useState(true);
  const [chartsError, setChartsError] = useState<string | null>(null);

  // Bug fix: scrollIntoView() walks every scrollable ancestor to bring its
  // target into view - including the page itself - which was dragging the
  // whole Admin Dashboard down to the bottom on every new message, not just
  // the chat box. Scoping this to the message list's own scrollTop keeps
  // the auto-scroll-to-latest-message inside the chat panel only (still the
  // expected chat behavior), without ever touching the page's own scroll
  // position.
  useEffect(() => {
    const el = messageListRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // Loaded once, on mount of this tab - both are server-cached once/day per
  // tenant, so there's no reason to poll or refetch on an interval.
  useEffect(() => {
    (async () => {
      try {
        const data = await apiFetch<AiInsightsResponse>("/ai-dashboard/insights");
        setInsightsData(data);
      } catch (e) {
        setInsightsError(e instanceof ApiError ? e.message : "Could not load insights.");
      } finally {
        setIsLoadingInsights(false);
      }
    })();

    (async () => {
      try {
        const data = await apiFetch<AiChartSummariesResponse>("/ai-dashboard/chart-summaries");
        setChartData(data);
      } catch (e) {
        setChartsError(e instanceof ApiError ? e.message : "Could not load chart summaries.");
      } finally {
        setIsLoadingCharts(false);
      }
    })();
  }, []);

  async function sendQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed || isAsking) return;

    setAskError(null);
    setQuestion("");
    setMessages((prev) => [...prev, { id: nextMessageId(), role: "user", text: trimmed }]);
    setIsAsking(true);
    try {
      const res = await apiFetch<AiAskResponse>("/ai-dashboard/ask", {
        method: "POST",
        body: JSON.stringify({ question: trimmed }),
      });
      setMessages((prev) => [
        ...prev,
        { id: nextMessageId(), role: "assistant", text: res.answer, status: res.status },
      ]);
    } catch (e) {
      // 429 (daily rate limit) and any other failure both surface as a
      // banner above the input, not a fake assistant message - a rate
      // limit or network error isn't something the AI "said".
      setAskError(e instanceof ApiError ? e.message : "Something went wrong asking that question.");
    } finally {
      setIsAsking(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto">
      {/* Chat */}
      <div className="card flex min-h-0 flex-col overflow-hidden">
        <div className="flex shrink-0 items-center gap-3 border-b border-zinc-100 bg-light-grey px-5 py-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal text-white">
            <Bot className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-lg leading-tight font-semibold text-navy">Ask about your business</h2>
            <p className="text-xs leading-tight text-muted-text">
              AI-powered answers about stock, sales, and staff
            </p>
          </div>
        </div>

        <div ref={messageListRef} className="flex max-h-96 min-h-48 flex-col gap-3 overflow-y-auto px-5 py-4">
          {messages.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-6 text-center">
              <p className="text-sm text-muted-text">
                Ask a question about stock, sales, or staff performance.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    onClick={() => sendQuestion(q)}
                    className="rounded-full border border-zinc-200 px-3 py-1.5 text-xs font-medium text-dark-text transition-colors duration-150 hover:border-teal hover:text-teal"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`flex items-end gap-2 ${m.role === "user" ? "justify-end" : "justify-start"}`}
              >
                {m.role === "assistant" && (
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal/10 text-teal">
                    <Bot className="h-3.5 w-3.5" />
                  </div>
                )}
                <div
                  className={`max-w-[75%] rounded-lg px-4 py-3 text-sm leading-relaxed ${
                    m.role === "user"
                      ? "bg-navy text-white"
                      : m.status === "unavailable"
                        ? "bg-warning-bg text-warning"
                        : "bg-light-grey text-dark-text"
                  }`}
                >
                  {m.role === "assistant" && m.status === "unavailable" && (
                    <span className="mb-1 flex items-center gap-1 text-xs font-semibold uppercase tracking-wide">
                      <AlertCircle className="h-3.5 w-3.5" />
                      Temporarily unavailable
                    </span>
                  )}
                  {m.text}
                </div>
              </div>
            ))
          )}
          {isAsking && (
            <div className="flex items-end justify-start gap-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal/10 text-teal">
                <Bot className="h-3.5 w-3.5" />
              </div>
              <div className="flex items-center gap-2 rounded-lg bg-light-grey px-4 py-3 text-sm text-muted-text">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-teal" />
                Thinking...
              </div>
            </div>
          )}
        </div>

        {askError && (
          <p className="banner-warning mx-5 mb-2 shrink-0">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {askError}
          </p>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(question);
          }}
          className="flex shrink-0 items-center gap-3 border-t border-zinc-100 px-5 py-3.5"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. What's my lowest stock item?"
            className="input flex-1"
            disabled={isAsking}
          />
          <button
            type="submit"
            disabled={isAsking || !question.trim()}
            className="btn-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            Ask
          </button>
        </form>
      </div>

      {/* Insight cards */}
      <div className="flex flex-col gap-3">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-navy">
          <Sparkles className="h-4 w-4 text-teal" />
          Insights
        </h2>
        {isLoadingInsights ? (
          <div className="card p-6">
            <Spinner label="Looking for insights..." />
          </div>
        ) : insightsError ? (
          <p className="banner-error">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {insightsError}
          </p>
        ) : (
          <>
            {insightsData && insightsData.detectorErrors.length > 0 && (
              <p className="banner-warning">
                <AlertCircle className="h-4 w-4 shrink-0" />
                Some insights could not be computed - the ones shown below are still accurate.
              </p>
            )}
            {insightsData && insightsData.insights.length === 0 ? (
              <div className="card p-6 text-sm text-muted-text">
                Nothing to flag right now - check back after more sales activity.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {insightsData?.insights.map((insight) => (
                  <div
                    key={insight.id}
                    className="card flex items-start gap-3 p-5 transition-shadow duration-150 hover:shadow-md"
                  >
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                        insight.severity === "warning" ? "bg-warning-bg text-warning" : "bg-teal/10 text-teal"
                      }`}
                    >
                      {insightIcon(insight)}
                    </div>
                    <p className="flex-1 text-sm leading-relaxed text-dark-text">
                      {insight.message}
                      {insight.aiPhrased && (
                        <Sparkles
                          className="ml-1.5 inline-block h-3.5 w-3.5 text-teal"
                          aria-label="AI-phrased"
                        >
                          <title>Phrased by AI</title>
                        </Sparkles>
                      )}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Chart summaries */}
      <div className="flex flex-col gap-3">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-navy">
          <BarChart3 className="h-4 w-4 text-teal" />
          Chart summaries
        </h2>
        {isLoadingCharts ? (
          <div className="card p-6">
            <Spinner label="Summarizing your charts..." />
          </div>
        ) : chartsError ? (
          <p className="banner-error">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {chartsError}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {CHART_ORDER.map((key) => {
              const summary = chartData?.summaries.find((s: AiChartSummary) => s.chart === key);
              if (!summary) return null;
              return (
                <div
                  key={key}
                  className="card flex flex-col gap-2 p-5 transition-shadow duration-150 hover:shadow-md"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-text">
                    <BarChart3 className="h-3.5 w-3.5 text-teal" />
                    {CHART_LABELS[key]}
                    {summary.aiPhrased && (
                      <Sparkles className="h-3 w-3 text-teal" aria-label="AI-phrased">
                        <title>Phrased by AI</title>
                      </Sparkles>
                    )}
                  </div>
                  <p className="text-sm leading-relaxed text-dark-text">{summary.summary}</p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
