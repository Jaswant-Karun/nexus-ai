"use client";

import { useState, useEffect, useCallback } from "react";
import { AppNavbar } from "@/components/layout/AppNavbar";
import { AppSidebar } from "@/components/sidebar/AppSidebar";
import {
  DateRangeToolbar,
  PricingAssumptionsCard,
  ProviderMixPanel,
} from "@/components/analytics/AnalyticsCharts";
import {
  formatCompact,
  formatLatency,
  formatPct,
  formatUsd,
  type PricingAssumption,
} from "@/components/analytics/analytics-types";

interface UsageData {
  summary: Array<{
    provider: string;
    requests: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    costUsd: number;
    successCount: number;
    failureCount: number;
    errorRatePct: number | null;
    avgLatencyMs: number | null;
  }>;
  byModel: Array<{
    provider: string;
    model: string;
    requests: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    costUsd: number;
    avgLatencyMs: number | null;
    p95LatencyMs: number | null;
    errorRatePct: number | null;
  }>;
  bySource: Array<{
    source: string;
    requests: number;
    totalTokens: number;
    costUsd: number;
    avgLatencyMs: number | null;
  }>;
  recent: Array<{
    id: string;
    timestamp: string;
    provider: string;
    model: string;
    source?: string;
    totalTokens: number;
    costUsd: number;
    success: boolean;
    latencyMs: number;
  }>;
  totals: {
    requests: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    costUsd: number;
    successCount: number;
    failureCount: number;
    avgLatencyMs: number | null;
    p50LatencyMs: number | null;
    p95LatencyMs: number | null;
    errorRatePct: number | null;
  };
  pricingAssumptions: PricingAssumption[];
}

export default function UsagePage() {
  const [data, setData] = useState<UsageData | null>(null);
  const [range, setRange] = useState("30d");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchUsage = useCallback(
    async (nextRange = range) => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch(`/api/ai/usage?range=${encodeURIComponent(nextRange)}`, {
          cache: "no-store",
        });
        const json = (await res.json()) as UsageData & { error?: string };
        if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
        setData(json);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load AI usage");
      } finally {
        setLoading(false);
      }
    },
    [range],
  );

  useEffect(() => {
    void fetchUsage(range);
  }, [fetchUsage, range]);

  const totals = data?.totals;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-dark-950 dark:text-gray-100 flex flex-col">
      <AppNavbar brandName="NEXUS AI" />
      <div className="flex flex-1 overflow-hidden">
        <AppSidebar className="hidden xl:flex" />

        <main className="flex-1 overflow-y-auto">
          <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                  AI Inference & Token Usage
                </h1>
                <p className="text-xs text-slate-500 dark:text-dark-400 mt-1">
                  Persisted in PostgreSQL across chat, agents, workflows, RAG QA, and jobs.
                </p>
              </div>
              <DateRangeToolbar
                range={range}
                from=""
                to=""
                loading={loading}
                onRangeChange={(p) => setRange(p)}
                onRefresh={() => void fetchUsage(range)}
                exportUrl={`/api/analytics?range=${encodeURIComponent(range)}&format=csv`}
              />
            </div>

            {error && (
              <div className="rounded-2xl border border-red-300 bg-red-50 px-5 py-3 text-xs text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">
                {error}
              </div>
            )}

            {loading && !data ? (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-24 rounded-2xl border border-slate-200 bg-white animate-pulse dark:border-white/10 dark:bg-dark-900/60" />
                ))}
              </div>
            ) : (
              data && (
                <>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-dark-900/60">
                      <p className="text-[11px] uppercase text-slate-500 dark:text-dark-400">Requests</p>
                      <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">
                        {formatCompact(totals?.requests ?? 0)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-dark-400 mt-0.5">
                        {totals?.successCount ?? 0} ok · {totals?.failureCount ?? 0} err
                      </p>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-dark-900/60">
                      <p className="text-[11px] uppercase text-slate-500 dark:text-dark-400">Total Tokens</p>
                      <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">
                        {formatCompact(totals?.totalTokens ?? 0)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-dark-400 mt-0.5">
                        {formatCompact(totals?.promptTokens ?? 0)} in / {formatCompact(totals?.completionTokens ?? 0)} out
                      </p>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-dark-900/60">
                      <p className="text-[11px] uppercase text-slate-500 dark:text-dark-400">Estimated Cost</p>
                      <p className="mt-1 text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
                        {formatUsd(totals?.costUsd ?? 0)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-dark-400 mt-0.5">
                        Catalog pricing estimate
                      </p>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-dark-900/60">
                      <p className="text-[11px] uppercase text-slate-500 dark:text-dark-400">Latency & Error Rate</p>
                      <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
                        {formatLatency(totals?.avgLatencyMs ?? null)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-dark-400 mt-0.5">
                        P95: {formatLatency(totals?.p95LatencyMs ?? null)} · Err: {formatPct(totals?.errorRatePct ?? null)}
                      </p>
                    </div>
                  </div>

                  <ProviderMixPanel providers={data.summary} />

                  <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-white/[0.08] dark:bg-dark-900/60">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
                      Recent Inference Events
                    </h2>
                    {data.recent.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-dark-400">
                        No AI requests recorded in this range.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {data.recent.slice(0, 20).map((ev) => (
                          <div
                            key={ev.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs dark:border-white/[0.05] dark:bg-dark-800/40"
                          >
                            <div>
                              <span className="font-bold text-slate-900 dark:text-white">
                                {ev.provider}/{ev.model}
                              </span>
                              <span className="ml-2 text-[11px] text-slate-500 dark:text-dark-400">
                                {ev.source ?? "chat"} · {new Date(ev.timestamp).toLocaleString()}
                              </span>
                            </div>
                            <div className="font-mono text-[11px] flex items-center gap-2.5">
                              <span>{formatCompact(ev.totalTokens)} tok</span>
                              <span>{ev.latencyMs}ms</span>
                              <span className="text-emerald-600 dark:text-emerald-400">
                                {formatUsd(ev.costUsd)}
                              </span>
                              <span className={ev.success ? "text-emerald-500" : "text-rose-500"}>
                                {ev.success ? "OK" : "ERR"}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <PricingAssumptionsCard
                    methodology="Catalog rates are multiplied by recorded prompt & completion tokens. Local Ollama / ML-Core fallbacks are estimated at $0.00."
                    models={data.pricingAssumptions}
                  />
                </>
              )
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
