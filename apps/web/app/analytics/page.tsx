"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppNavbar } from "@/components/layout/AppNavbar";
import { AppSidebar } from "@/components/sidebar/AppSidebar";
import { cn } from "@/lib/utils";
import {
  ActivityTrendChart,
  AvailabilityBadge,
  DateRangeToolbar,
  DeltaBadge,
  PricingAssumptionsCard,
  ProviderMixPanel,
} from "@/components/analytics/AnalyticsCharts";
import {
  ANALYTICS_SUBNAV,
  formatCompact,
  formatLatency,
  formatPct,
  formatUsd,
  type PlatformAnalyticsPayload,
} from "@/components/analytics/analytics-types";

export default function AnalyticsPage() {
  const [data, setData] = useState<PlatformAnalyticsPayload | null>(null);
  const [range, setRange] = useState("30d");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadAnalytics = useCallback(
    async (nextRange = range, nextFrom = customFrom, nextTo = customTo) => {
      setLoading(true);
      setError("");
      try {
        const qs = new URLSearchParams();
        if (nextRange === "custom" && nextFrom && nextTo) {
          qs.set("from", new Date(`${nextFrom}T00:00:00.000Z`).toISOString());
          qs.set("to", new Date(`${nextTo}T23:59:59.999Z`).toISOString());
        } else {
          qs.set("range", nextRange);
        }
        const res = await fetch(`/api/analytics?${qs.toString()}`, { cache: "no-store" });
        const json = (await res.json()) as {
          success: boolean;
          data?: PlatformAnalyticsPayload;
          error?: string;
        };
        if (json.success && json.data) {
          setData(json.data);
        } else {
          setError(json.error ?? "Failed to load analytics");
        }
      } catch {
        setError("Network error while fetching analytics");
      } finally {
        setLoading(false);
      }
    },
    [range, customFrom, customTo],
  );

  useEffect(() => {
    void loadAnalytics(range, customFrom, customTo);
  }, [loadAnalytics, range, customFrom, customTo]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-dark-950 dark:text-gray-100 flex flex-col">
      <AppNavbar brandName="NEXUS AI" />
      <div className="flex flex-1">
        <AppSidebar activeNav="analytics" className="hidden xl:flex" />

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Drill-down subnav */}
          <nav
            aria-label="Analytics sections"
            className="flex gap-1.5 overflow-x-auto border-b border-slate-200 bg-white px-4 py-2.5 dark:border-white/[0.06] dark:bg-dark-900/80"
          >
            {ANALYTICS_SUBNAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                  item.href === "/analytics"
                    ? "bg-brand-600 text-white"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]",
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <main className="flex-1 p-4 sm:p-6 md:p-8 space-y-6 max-w-7xl mx-auto w-full">
            {/* Header */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  Platform Intelligence Analytics
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                  Database-persisted metrics across all 15 platform dimensions with prior-period comparison.
                </p>
              </div>
              <DateRangeToolbar
                range={range}
                from={customFrom}
                to={customTo}
                loading={loading}
                onRangeChange={(preset) => {
                  setRange(preset);
                  setCustomFrom("");
                  setCustomTo("");
                }}
                onCustomRangeApply={(f, t) => {
                  setCustomFrom(f);
                  setCustomTo(t);
                  setRange("custom");
                }}
                onRefresh={() => void loadAnalytics(range, customFrom, customTo)}
                exportUrl={`/api/analytics?range=${encodeURIComponent(range)}&format=csv`}
              />
            </div>

            {error && (
              <div className="rounded-2xl border border-red-300 bg-red-50 px-5 py-4 text-sm text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300 flex items-center justify-between gap-3">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => void loadAnalytics(range, customFrom, customTo)}
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Retry
                </button>
              </div>
            )}

            {loading && !data ? (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
                {Array.from({ length: 15 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-24 rounded-2xl border border-slate-200 bg-white animate-pulse dark:border-white/[0.06] dark:bg-dark-900/60"
                  />
                ))}
              </div>
            ) : (
              data && (
                <>
                  {/* Telemetry Availability Status Banner */}
                  <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs dark:border-white/[0.08] dark:bg-dark-900/60">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      Telemetry Sources:
                    </span>
                    {[
                      { label: "PostgreSQL", ok: data.availability.database === "available" },
                      { label: "AI Inference", ok: data.availability.aiTelemetry === "available" },
                      { label: "Workflows", ok: data.availability.workflowTelemetry === "available" },
                      { label: "Agents", ok: data.availability.agentTelemetry === "available" },
                      { label: "RAG & Retrieval", ok: data.availability.ragTelemetry === "available" },
                      { label: "Python AI Service", ok: data.availability.upstreamAiService === "available" },
                    ].map((s) => (
                      <span
                        key={s.label}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium border",
                          s.ok
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
                        )}
                      >
                        <span className={cn("h-1.5 w-1.5 rounded-full", s.ok ? "bg-emerald-500" : "bg-amber-500")} />
                        {s.label}: {s.ok ? "Active" : "No Samples / Unavailable"}
                      </span>
                    ))}
                  </div>

                  {/* All 15 Real Metrics Grid */}
                  <section aria-label="15 Core Platform Metrics" className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
                    {[
                      { label: "1. Total Users", value: data.users.totalUsers.current, sub: `${data.users.verifiedUsers} verified`, delta: data.users.newUsersInRange, href: "/analytics/users" },
                      { label: "2. Active Users", value: data.users.activeUsers.current, sub: "Active in window", delta: data.users.activeUsers, href: "/analytics/users" },
                      { label: "3. Projects", value: data.projects.totalProjects.current, sub: `${data.projects.completedTasks}/${data.projects.totalTasks} tasks done`, delta: data.projects.projectsInRange, href: "/analytics/projects" },
                      { label: "4. Conversations", value: data.conversations.totalConversations.current, sub: `${data.conversations.totalMessages.current} messages`, delta: data.conversations.conversationsInRange, href: "/chat" },
                      { label: "5. AI Requests", value: formatCompact(data.ai.requests.current), sub: `${data.ai.successCount} ok · ${data.ai.failureCount} err`, delta: data.ai.requests, href: "/analytics/ai" },
                      { label: "6. Workflow Runs", value: data.workflows.executions.current, sub: `${data.workflows.allTimeExecutions} all-time`, delta: data.workflows.executions, href: "/analytics/workflows" },
                      { label: "7. Workflow Outcomes", value: `${data.workflows.completed} / ${data.workflows.failed}`, sub: `Success: ${formatPct(data.workflows.successRatePct.value)}`, rate: data.workflows.successRatePct, href: "/analytics/workflows" },
                      { label: "8. Agent Executions", value: data.agents.executions.current, sub: `${data.agents.deployedAgents} fleet · ${formatPct(data.agents.successRatePct.value)} ok`, delta: data.agents.executions, href: "/agents" },
                      { label: "9. Providers Active", value: data.ai.byProvider.length, sub: `${data.ai.byModel.length} models used`, href: "/analytics/ai" },
                      { label: "10. Token Consumption", value: formatCompact(data.ai.totalTokens.current), sub: `${formatCompact(data.ai.promptTokens)} in / ${formatCompact(data.ai.completionTokens)} out`, delta: data.ai.totalTokens, href: "/analytics/ai" },
                      { label: "11. Estimated Cost", value: formatUsd(data.ai.estimatedCostUsd.current), sub: "Catalog pricing estimate", delta: data.ai.estimatedCostUsd, invert: true, href: "/analytics/ai" },
                      { label: "12. AI Mean Latency", value: formatLatency(data.ai.avgLatencyMs.value), sub: `P50 ${formatLatency(data.ai.p50LatencyMs)} · P95 ${formatLatency(data.ai.p95LatencyMs)}`, rate: data.ai.avgLatencyMs, href: "/analytics/ai" },
                      { label: "13. AI Error Rate", value: formatPct(data.ai.errorRatePct.value), sub: `WF fail: ${formatPct(data.workflows.failureRatePct.value)}`, rate: data.ai.errorRatePct, href: "/analytics/ai" },
                      { label: "14. RAG Usage", value: data.rag.queries.current, sub: `${data.rag.indexedDocs} docs · ${data.rag.totalChunks} chunks`, delta: data.rag.queries, href: "/analytics/search" },
                      { label: "15. Doc Processing Jobs", value: data.documentJobs.totalJobs.current, sub: `${data.documentJobs.completed} done · ${data.documentJobs.failed} fail`, delta: data.documentJobs.totalJobs, href: "/analytics/storage" },
                    ].map((card) => (
                      <Link
                        key={card.label}
                        href={card.href}
                        className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-brand-500/40 transition-all dark:border-white/[0.08] dark:bg-dark-900/60"
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            {card.label}
                          </p>
                        </div>
                        <div className="mt-2 flex items-baseline justify-between gap-2 flex-wrap">
                          <span
                            className={cn(
                              "text-xl sm:text-2xl font-extrabold",
                              card.value === "Unavailable"
                                ? "text-amber-600 dark:text-amber-300 text-base sm:text-lg"
                                : "text-slate-900 dark:text-white",
                            )}
                          >
                            {card.value}
                          </span>
                          {card.delta && (
                            <DeltaBadge
                              deltaPct={card.delta.deltaPct}
                              previous={card.delta.previous}
                              invertColors={card.invert}
                            />
                          )}
                        </div>
                        <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {card.sub}
                        </p>
                      </Link>
                    ))}
                  </section>

                  {/* Charts */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                    <div className="lg:col-span-2">
                      <ActivityTrendChart series={data.timeSeries} title="Daily / Hourly Usage Breakdown" />
                    </div>
                    <ProviderMixPanel providers={data.ai.byProvider} />
                  </div>

                  {/* Agent Executions & Workflows Breakdown */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {/* Agent Execution Statistics */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-white/[0.08] dark:bg-dark-900/60">
                      <div className="flex items-center justify-between mb-4">
                        <div>
                          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                            Agent Execution Statistics
                          </h2>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Mean duration: {formatLatency(data.agents.avgDurationMs.value)} · Error rate:{" "}
                            <AvailabilityBadge metric={data.agents.errorRatePct} unit="%" />
                          </p>
                        </div>
                        <Link href="/agents" className="text-xs font-semibold text-brand-500">
                          Agents →
                        </Link>
                      </div>
                      {data.agents.byAgent.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                          No agent executions persisted in this timeframe.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {data.agents.byAgent.map((ag) => (
                            <div
                              key={ag.agentType}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5 text-xs dark:border-white/[0.05] dark:bg-dark-800/40"
                            >
                              <div>
                                <p className="font-bold text-slate-900 dark:text-white">{ag.agentName}</p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {ag.runs} runs · {ag.successRuns} ok / {ag.failedRuns} fail
                                </p>
                              </div>
                              <div className="text-right font-mono text-[11px]">
                                <p className="text-slate-700 dark:text-slate-200">
                                  {formatPct(ag.successRatePct)} · {formatLatency(ag.avgDurationMs)}
                                </p>
                                <p className="text-emerald-600 dark:text-emerald-400">
                                  {formatCompact(ag.totalTokens)} tok · {formatUsd(ag.costUsd)}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* RAG & Document Processing Jobs */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-white/[0.08] dark:bg-dark-900/60 space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                            RAG Usage & Document Processing Jobs
                          </h2>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {data.rag.queries.current} RAG queries · {data.documentJobs.totalJobs.current} jobs
                          </p>
                        </div>
                        <Link href="/analytics/search" className="text-xs font-semibold text-brand-500">
                          Details →
                        </Link>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 text-xs">
                        <div className="rounded-xl bg-slate-50 p-3 dark:bg-dark-800/50">
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">RAG Modes</p>
                          <p className="mt-1 font-bold text-slate-900 dark:text-white">
                            {data.rag.searchQueries} search · {data.rag.qaRequests} QA · {data.rag.chatRetrievals} chat
                          </p>
                        </div>
                        <div className="rounded-xl bg-slate-50 p-3 dark:bg-dark-800/50">
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Grounded QA / Zero-Hit</p>
                          <p className="mt-1 font-bold text-slate-900 dark:text-white">
                            {formatPct(data.rag.groundedQaRatePct.value)} / {formatPct(data.rag.zeroHitRatePct.value)}
                          </p>
                        </div>
                        <div className="rounded-xl bg-slate-50 p-3 dark:bg-dark-800/50">
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Job Queue</p>
                          <p className="mt-1 font-bold text-slate-900 dark:text-white">
                            {data.documentJobs.completed} ok · {data.documentJobs.pending} queue · {data.documentJobs.failed} fail
                          </p>
                        </div>
                        <div className="rounded-xl bg-slate-50 p-3 dark:bg-dark-800/50">
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Job Latency / Fail</p>
                          <p className="mt-1 font-bold text-slate-900 dark:text-white">
                            {formatLatency(data.documentJobs.avgDurationMs.value)} · {formatPct(data.documentJobs.failureRatePct.value)}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Documented Cost Assumptions */}
                  <PricingAssumptionsCard
                    methodology={data.pricingAssumptions.methodology}
                    models={data.pricingAssumptions.models}
                  />
                </>
              )
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
