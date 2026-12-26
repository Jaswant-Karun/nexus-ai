"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { AppNavbar } from "@/components/layout/AppNavbar";
import { AppSidebar } from "@/components/sidebar/AppSidebar";
import { NavIcon } from "@/components/navigation/NavIcon";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { motion } from "framer-motion";
import { APP_NAV } from "@/constants/navigation";
import {
  DateRangeToolbar,
  DeltaBadge,
} from "@/components/analytics/AnalyticsCharts";

const ActivityTrendChart = dynamic(
  () => import("@/components/analytics/AnalyticsCharts").then((m) => m.ActivityTrendChart),
  { ssr: false, loading: () => <div className="h-56 rounded-2xl bg-white/[0.03] animate-pulse" /> },
);

const ProviderMixPanel = dynamic(
  () => import("@/components/analytics/AnalyticsCharts").then((m) => m.ProviderMixPanel),
  { ssr: false, loading: () => <div className="h-56 rounded-2xl bg-white/[0.03] animate-pulse" /> },
);
import {
  formatCompact,
  formatLatency,
  formatPct,
  formatUsd,
  type PlatformAnalyticsPayload,
} from "@/components/analytics/analytics-types";

interface DashboardStatsResponse {
  activeAgents: number;
  totalAgents: number;
  activeWorkflows: number;
  totalConversations: number;
  totalMessages: number;
  knowledgeDocs: number;
  storageFiles: number;
  storageSizeGB: number;
  aiJobsDone: number;
  recentAgents: {
    id: string;
    name: string;
    status: string;
    model: string;
    conversations: number;
    createdAt: string;
  }[];
  analytics: PlatformAnalyticsPayload;
}

function DashboardMetricCard({
  title,
  value,
  sub,
  icon,
  href,
  deltaPct,
  previous,
  invertDelta = false,
  isUnavailable = false,
  index = 0,
}: {
  title: string;
  value: string | number;
  sub: string;
  icon: string;
  href?: string;
  deltaPct?: number | null;
  previous?: number | null;
  invertDelta?: boolean;
  isUnavailable?: boolean;
  index?: number;
}) {
  const inner = (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, delay: Math.min(index * 0.03, 0.25) }}
      className={cn(
        "h-full rounded-2xl border p-4 sm:p-5 shadow-xs transition-all hover:border-brand-500/40 hover:shadow-sm backdrop-blur-md",
        "bg-white border-slate-200 dark:bg-dark-900/65 dark:border-white/[0.08]",
      )}
    >
      <div className="flex items-start justify-between gap-2 mb-2.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-dark-300">
          {title}
        </p>
        <span className="text-lg">{icon}</span>
      </div>
      <div className="flex items-baseline justify-between gap-2 flex-wrap">
        <p
          className={cn(
            "text-2xl sm:text-3xl font-extrabold tracking-tight",
            isUnavailable
              ? "text-amber-600 dark:text-amber-300 text-xl sm:text-2xl"
              : "text-slate-900 dark:text-white",
          )}
        >
          {value}
        </p>
        {previous !== undefined && (
          <DeltaBadge
            deltaPct={deltaPct ?? null}
            previous={previous}
            invertColors={invertDelta}
          />
        )}
      </div>
      <p className="mt-1.5 text-xs text-slate-500 dark:text-dark-400 leading-snug">{sub}</p>
    </motion.div>
  );

  if (href) {
    return (
      <Link href={href} className="block h-full">
        {inner}
      </Link>
    );
  }
  return inner;
}

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStatsResponse | null>(null);
  const [range, setRange] = useState("30d");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadStats = useCallback(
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
        const r = await fetch(`/api/dashboard/stats?${qs.toString()}`, { cache: "no-store" });
        const d = (await r.json()) as {
          success: boolean;
          data?: DashboardStatsResponse;
          error?: string;
        };
        if (d.success && d.data) {
          setStats(d.data);
        } else {
          setError(d.error ?? "Failed to load stats");
        }
      } catch {
        setError("Network error — could not reach the server");
      } finally {
        setLoading(false);
      }
    },
    [range, customFrom, customTo],
  );

  useEffect(() => {
    void loadStats(range, customFrom, customTo);
  }, [loadStats, range, customFrom, customTo]);

  const STATUS_BADGE: Record<string, string> = {
    ACTIVE: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30",
    COMPLETED: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30",
    PAUSED: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30",
    FAILED: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/30",
    DRAFT: "bg-slate-200 text-slate-600 border-slate-300 dark:bg-dark-700/60 dark:text-dark-300 dark:border-dark-600/40",
  };

  const a = stats?.analytics;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors duration-200 dark:bg-dark-950 dark:text-gray-100 flex flex-col">
      <AppNavbar brandName="NEXUS AI" />

      <div className="flex flex-1">
        <AppSidebar activeNav="dashboard" className="hidden xl:flex" />

        <div className="flex min-w-0 flex-1 flex-col">
          <nav
            aria-label="Platform modules"
            className="flex xl:hidden gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 sm:px-4 py-2 dark:border-white/[0.06] dark:bg-dark-950/90"
          >
            {APP_NAV.map((item) => (
              <Link
                key={item.id}
                href={item.href}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors",
                  item.id === "dashboard"
                    ? "bg-brand-600 text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-dark-300 dark:hover:bg-white/[0.06] dark:hover:text-white",
                )}
              >
                <NavIcon id={item.id} className="h-3.5 w-3.5 shrink-0" />
                {item.label}
              </Link>
            ))}
          </nav>

          <main className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 space-y-6 max-w-7xl mx-auto w-full">
            {/* Header & Controls */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                    Adaptive Intelligence Overview
                  </h1>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border",
                      loading
                        ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/20"
                        : error
                          ? "bg-red-50 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/20"
                          : "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/20",
                    )}
                  >
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full",
                        loading ? "bg-amber-500 animate-pulse" : error ? "bg-red-500" : "bg-emerald-500",
                      )}
                    />
                    {loading ? "Syncing..." : error ? "DB Error" : "PostgreSQL Live"}
                  </span>
                </div>
                <p className="text-slate-500 dark:text-dark-300 text-xs sm:text-sm mt-1">
                  Persistent telemetry across users, projects, multi-model inference, workflows, agents, RAG & document jobs.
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
                onRefresh={() => void loadStats(range, customFrom, customTo)}
                exportUrl={`/api/analytics?range=${encodeURIComponent(range)}&format=csv`}
              />
            </div>

            {error && !loading && (
              <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="font-bold">Telemetry Error</p>
                  <p className="text-xs mt-0.5">{error}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadStats(range, customFrom, customTo)}
                  className="self-start sm:self-auto rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500"
                >
                  Retry
                </button>
              </div>
            )}

            {loading && !a ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div
                    key={i}
                    className="rounded-2xl border border-slate-200 bg-white p-5 h-28 animate-pulse dark:border-white/[0.06] dark:bg-dark-900/60"
                  />
                ))}
              </div>
            ) : (
              a && (
                <>
                  {/* Primary KPI Grid (All core metrics with real deltas & drill-downs) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    <DashboardMetricCard
                      index={0}
                      title="Users & Active"
                      value={`${a.users.activeUsers.current} / ${a.users.totalUsers.current}`}
                      sub={`${a.users.verifiedUsers} verified · +${a.users.newUsersInRange.current} new`}
                      icon="👥"
                      href="/analytics/users"
                      deltaPct={a.users.activeUsers.deltaPct}
                      previous={a.users.activeUsers.previous}
                    />
                    <DashboardMetricCard
                      index={1}
                      title="Projects & Tasks"
                      value={a.projects.totalProjects.current}
                      sub={`${a.projects.completedTasks}/${a.projects.totalTasks} tasks · ${a.projects.totalReports} reports`}
                      icon="📁"
                      href="/analytics/projects"
                      deltaPct={a.projects.projectsInRange.deltaPct}
                      previous={a.projects.projectsInRange.previous}
                    />
                    <DashboardMetricCard
                      index={2}
                      title="Conversations"
                      value={a.conversations.totalConversations.current}
                      sub={`${a.conversations.totalMessages.current} messages (+${a.conversations.messagesInRange.current} in range)`}
                      icon="💬"
                      href="/chat"
                      deltaPct={a.conversations.conversationsInRange.deltaPct}
                      previous={a.conversations.conversationsInRange.previous}
                    />
                    <DashboardMetricCard
                      index={3}
                      title="AI Requests"
                      value={formatCompact(a.ai.requests.current)}
                      sub={`${formatCompact(a.ai.totalTokens.current)} tokens · ${formatUsd(a.ai.estimatedCostUsd.current)} est.`}
                      icon="🧠"
                      href="/analytics/ai"
                      deltaPct={a.ai.requests.deltaPct}
                      previous={a.ai.requests.previous}
                    />
                    <DashboardMetricCard
                      index={4}
                      title="Workflow Runs"
                      value={a.workflows.executions.current}
                      sub={`${a.workflows.completed} completed · ${a.workflows.failed} failed (${formatPct(a.workflows.successRatePct.value)} pass)`}
                      icon="⚡"
                      href="/analytics/workflows"
                      deltaPct={a.workflows.executions.deltaPct}
                      previous={a.workflows.executions.previous}
                    />
                    <DashboardMetricCard
                      index={5}
                      title="Agent Executions"
                      value={a.agents.executions.current}
                      sub={`${a.agents.activeAgents}/${a.agents.deployedAgents} fleet · ${a.agents.successCount} ok / ${a.agents.failedCount} fail`}
                      icon="🤖"
                      href="/agents"
                      deltaPct={a.agents.executions.deltaPct}
                      previous={a.agents.executions.previous}
                    />
                    <DashboardMetricCard
                      index={6}
                      title="Mean Latency & Error"
                      value={formatLatency(a.ai.avgLatencyMs.value)}
                      sub={`P95: ${formatLatency(a.ai.p95LatencyMs)} · Error rate: ${formatPct(a.ai.errorRatePct.value)}`}
                      icon="⏱️"
                      href="/analytics/ai"
                      isUnavailable={a.ai.avgLatencyMs.availability === "unavailable"}
                    />
                    <DashboardMetricCard
                      index={7}
                      title="RAG & Doc Jobs"
                      value={`${a.rag.queries.current} RAG · ${a.documentJobs.totalJobs.current} Jobs`}
                      sub={`${a.rag.indexedDocs} docs indexed · ${a.documentJobs.completed} done / ${a.documentJobs.failed} failed`}
                      icon="📚"
                      href="/analytics/storage"
                      deltaPct={a.rag.queries.deltaPct}
                      previous={a.rag.queries.previous}
                    />
                  </div>

                  {/* Charts Row */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                    <div className="lg:col-span-2">
                      <ActivityTrendChart
                        series={a.timeSeries}
                        title="AI, Workflow, Agent & RAG Activity"
                      />
                    </div>
                    <div>
                      <ProviderMixPanel providers={a.ai.byProvider} />
                    </div>
                  </div>

                  {/* Agents & Recent Activity */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {/* Deployed Agents */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm dark:border-white/[0.08] dark:bg-dark-900/60">
                      <div className="flex items-center justify-between mb-4">
                        <div>
                          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                            Agents & Execution Health
                          </h2>
                          <p className="text-[11px] text-slate-500 dark:text-dark-400">
                            {a.agents.executions.current} runs · Success: {formatPct(a.agents.successRatePct.value)}
                          </p>
                        </div>
                        <Link
                          href="/analytics"
                          className="text-xs font-semibold text-brand-600 hover:text-brand-500 dark:text-brand-400"
                        >
                          Full Analytics →
                        </Link>
                      </div>

                      {a.agents.recentAgents.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-dark-400 py-4">
                          No workspace agents configured yet.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {a.agents.recentAgents.map((agent) => (
                            <div
                              key={agent.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 dark:border-white/[0.05] dark:bg-dark-800/50"
                            >
                              <div className="min-w-0">
                                <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                                  {agent.name}
                                </p>
                                <p className="text-[11px] font-mono text-slate-500 dark:text-dark-400">
                                  {agent.model} · {agent.conversations} sessions
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                <span
                                  className={cn(
                                    "rounded-full px-2.5 py-0.5 text-[10px] font-semibold",
                                    STATUS_BADGE[agent.status] ?? STATUS_BADGE.DRAFT,
                                  )}
                                >
                                  {agent.status}
                                </span>
                                <Link
                                  href={`/chat?agent=${agent.id}`}
                                  className="rounded-lg bg-brand-50 px-2.5 py-1 text-[11px] font-semibold text-brand-700 hover:bg-brand-100 dark:bg-brand-500/10 dark:text-brand-300"
                                >
                                  Chat →
                                </Link>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Recent Telemetry Feed */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm dark:border-white/[0.08] dark:bg-dark-900/60">
                      <div className="flex items-center justify-between mb-4">
                        <div>
                          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                            Recent Persisted Activity
                          </h2>
                          <p className="text-[11px] text-slate-500 dark:text-dark-400">
                            Live execution events across AI, DAGs, agents & RAG
                          </p>
                        </div>
                        <Link
                          href="/analytics/workflows"
                          className="text-xs font-semibold text-brand-600 hover:text-brand-500 dark:text-brand-400"
                        >
                          Drill Down →
                        </Link>
                      </div>

                      {a.recentActivity.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-dark-400 py-4">
                          No persisted activity events recorded yet. Run a chat, workflow, agent, or knowledge search.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {a.recentActivity.slice(0, 6).map((item) => (
                            <div
                              key={item.id}
                              className="flex items-start justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 dark:border-white/[0.05] dark:bg-dark-800/50"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                  {item.title}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-dark-400 truncate">
                                  {item.subtitle}
                                </p>
                              </div>
                              <span
                                className={cn(
                                  "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                                  STATUS_BADGE[item.status] ?? STATUS_BADGE.DRAFT,
                                )}
                              >
                                {item.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
