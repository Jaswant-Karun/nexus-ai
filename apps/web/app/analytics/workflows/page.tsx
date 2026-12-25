"use client";

import { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { DateRangeToolbar } from "@/components/analytics/AnalyticsCharts";
import {
  ANALYTICS_SUBNAV,
  formatCompact,
  formatLatency,
  formatPct,
  formatUsd,
  type PlatformAnalyticsPayload,
} from "@/components/analytics/analytics-types";

export default function AnalyticsWorkflowsPage() {
  const [data, setData] = useState<PlatformAnalyticsPayload | null>(null);
  const [range, setRange] = useState("30d");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (nextRange = range) => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch(`/api/analytics?range=${encodeURIComponent(nextRange)}`, {
        cache: "no-store",
      });
      const json = (await r.json()) as {
        success: boolean;
        data?: PlatformAnalyticsPayload;
        error?: string;
      };
      if (json.success && json.data) setData(json.data);
      else setError(json.error ?? "Failed to load workflow analytics");
    } catch {
      setError("Network error");
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    void load(range);
  }, [load, range]);

  return (
    <ModuleLayout
      title="Workflow DAG Execution Analytics"
      subtitle="Live execution volume, success vs failure counts, node latency, and workflow telemetry"
      subnav={ANALYTICS_SUBNAV}
      actions={
        <DateRangeToolbar
          range={range}
          from=""
          to=""
          loading={loading}
          onRangeChange={(p) => setRange(p)}
          onRefresh={() => void load(range)}
        />
      }
    >
      <div className="space-y-6">
        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
            {error}
          </div>
        )}

        {loading && !data ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-24 rounded-2xl border border-slate-800 bg-slate-900/50 animate-pulse" />
            ))}
          </div>
        ) : (
          data && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400">Workflow Executions</div>
                  <div className="text-2xl font-bold text-white mt-1">
                    {data.workflows.executions.current}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    {data.workflows.allTimeExecutions} all-time · {data.workflows.activeWorkflows}/{data.workflows.totalWorkflows} active DAGs
                  </div>
                </div>
                <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400">Successful vs Failed</div>
                  <div className="text-2xl font-bold text-emerald-400 mt-1">
                    {data.workflows.completed} / {data.workflows.failed}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    Success rate: {formatPct(data.workflows.successRatePct.value)}
                  </div>
                </div>
                <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400">Mean DAG Duration</div>
                  <div className="text-2xl font-bold text-white font-mono mt-1">
                    {formatLatency(data.workflows.avgDurationMs.value)}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    {data.workflows.running} running · {data.workflows.pausedApproval} awaiting approval
                  </div>
                </div>
                <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400">Workflow Tokens & Cost</div>
                  <div className="text-2xl font-bold text-white font-mono mt-1">
                    {formatCompact(data.workflows.totalTokens)}
                  </div>
                  <div className="text-[11px] text-emerald-400 mt-1">
                    {formatUsd(data.workflows.costUsd)} · {data.workflows.activeSchedules} schedules
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5">
                  <h3 className="text-sm font-bold text-white mb-3">Node Performance by Type</h3>
                  {data.workflows.nodeLatencyByKind.length === 0 ? (
                    <p className="text-xs text-slate-400">No workflow node executions in this range.</p>
                  ) : (
                    <div className="space-y-2">
                      {data.workflows.nodeLatencyByKind.map((n) => (
                        <div
                          key={n.nodeKind}
                          className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 text-xs"
                        >
                          <span className="font-bold text-white uppercase">{n.nodeKind}</span>
                          <span className="font-mono text-slate-300">
                            {n.count} runs · {formatLatency(n.avgDurationMs)} · {formatCompact(n.totalTokens)} tok
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5">
                  <h3 className="text-sm font-bold text-white mb-3">Recent Workflow Executions</h3>
                  {data.workflows.recentExecutions.length === 0 ? (
                    <p className="text-xs text-slate-400">No executions recorded in this range.</p>
                  ) : (
                    <div className="space-y-2">
                      {data.workflows.recentExecutions.map((ex) => (
                        <div
                          key={ex.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-white truncate">{ex.workflowName}</p>
                            <p className="text-[11px] text-slate-400 font-mono">
                              {ex.triggerType} · {formatLatency(ex.durationMs)} · {ex.tokensUsed} tok
                            </p>
                          </div>
                          <span className="shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-semibold border border-slate-700 text-slate-200">
                            {ex.status}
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
      </div>
    </ModuleLayout>
  );
}
