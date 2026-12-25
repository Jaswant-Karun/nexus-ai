"use client";

import { useEffect, useState } from "react";

interface AdminAnalyticsSummary {
  totalUsers: number;
  activeUsers: number;
  totalOrgs: number;
  totalProjects: number;
  totalAgents: number;
  agentExecutions: number;
  totalWorkflows: number;
  workflowExecutions: number;
  workflowSuccessRatePct: number | null;
  totalFiles: number;
  totalAiJobs: number;
  totalMessages: number;
  totalDocs: number;
  aiRequests: number;
  estimatedCostUsd: number;
  errorRatePct: number | null;
  avgLatencyMs: number | null;
}

const WEB_URL = process.env.NEXT_PUBLIC_WEB_URL ?? "http://127.0.0.1:3000";

export default function AnalyticsPage() {
  const [range, setRange] = useState("30d");
  const [summary, setSummary] = useState<AdminAnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    fetch(`${WEB_URL}/api/admin/summary?range=${encodeURIComponent(range)}`, {
      credentials: "include",
      cache: "no-store",
    })
      .then(async (r) => {
        const json = (await r.json()) as {
          success?: boolean;
          data?: AdminAnalyticsSummary;
          error?: string;
        };
        if (!r.ok || !json.success || !json.data) {
          throw new Error(json.error ?? `HTTP ${r.status}`);
        }
        if (active) setSummary(json.data);
      })
      .catch((err) => {
        if (active) {
          setSummary(null);
          setError(err instanceof Error ? err.message : "Telemetry unavailable");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [range]);

  const rows = summary
    ? [
        { label: "Total / Active Users", value: `${summary.activeUsers} active / ${summary.totalUsers} total` },
        { label: "Organizations & Projects", value: `${summary.totalOrgs} orgs · ${summary.totalProjects} projects` },
        { label: "AI Requests", value: String(summary.aiRequests) },
        {
          label: "Mean Latency & Error Rate",
          value: `${summary.avgLatencyMs === null ? "Unavailable" : `${summary.avgLatencyMs} ms`} · ${summary.errorRatePct === null ? "Unavailable" : `${summary.errorRatePct}%`}`,
        },
        {
          label: "Workflow Executions (Pass Rate)",
          value: `${summary.workflowExecutions} runs (${summary.workflowSuccessRatePct === null ? "Unavailable" : `${summary.workflowSuccessRatePct}%`})`,
        },
        { label: "Agent Executions", value: `${summary.agentExecutions} runs (${summary.totalAgents} deployed)` },
        { label: "Estimated Cost (Catalog Rates)", value: `$${summary.estimatedCostUsd.toFixed(4)}` },
        { label: "Knowledge Docs & Doc Jobs Done", value: `${summary.totalDocs} docs · ${summary.totalAiJobs} jobs` },
      ]
    : [];

  return (
    <main className="min-h-screen bg-[#090b12] p-5 text-slate-100 sm:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">Platform analytics</p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-white">Usage analytics</h1>
            <p className="mt-1 text-sm text-slate-400">
              Live database telemetry from {WEB_URL}/api/admin/summary.
            </p>
          </div>

          <div className="flex gap-1 rounded-xl border border-white/10 bg-[#111521] p-1 self-start">
            {["24h", "7d", "30d", "90d", "all"].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setRange(preset)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold uppercase ${
                  range === preset ? "bg-cyan-600 text-white" : "text-slate-400 hover:text-white"
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </header>

        {error && (
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
            Admin telemetry unavailable: {error}. Sign in as ADMIN on the primary web app or configure NEXT_PUBLIC_WEB_URL.
          </div>
        )}

        <section className="overflow-hidden rounded-2xl border border-white/10 bg-[#111521]">
          <div className="border-b border-white/[0.06] p-5 flex items-center justify-between">
            <h2 className="font-bold text-white">Persisted Cluster Metrics</h2>
            <span className="text-xs text-slate-400">
              {loading ? "Loading..." : summary ? "Live PostgreSQL" : "Unavailable"}
            </span>
          </div>
          {loading ? (
            <p className="p-5 text-xs text-slate-400 animate-pulse">Loading persisted analytics...</p>
          ) : rows.length === 0 ? (
            <p className="p-5 text-xs text-slate-400">Unavailable while disconnected or unauthenticated.</p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {rows.map((row) => (
                <div key={row.label} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <span className="text-sm text-slate-300">{row.label}</span>
                  <span className="text-sm font-semibold text-white font-mono">{row.value}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
