"use client";

import { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { DateRangeToolbar } from "@/components/analytics/AnalyticsCharts";
import {
  ANALYTICS_SUBNAV,
  type PlatformAnalyticsPayload,
} from "@/components/analytics/analytics-types";

export default function AnalyticsProjectsPage() {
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
      else setError(json.error ?? "Failed to load project analytics");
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
      title="Project Velocity & Workspace Analytics"
      subtitle="Live project counts, task completion breakdown, and intelligence report generation metrics"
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
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-24 rounded-2xl border border-slate-800 bg-slate-900/50 animate-pulse" />
            ))}
          </div>
        ) : (
          data && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400 mb-1">Total Projects</div>
                  <div className="text-2xl font-bold text-white">
                    {data.projects.totalProjects.current}
                  </div>
                  <div className="text-xs text-emerald-400 mt-1">
                    {data.projects.activeProjects} active · +{data.projects.projectsInRange.current} created in range
                  </div>
                </div>
                <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400 mb-1">Project Tasks Completed</div>
                  <div className="text-2xl font-bold text-white">
                    {data.projects.completedTasks} / {data.projects.totalTasks}
                  </div>
                  <div className="text-xs text-indigo-400 mt-1">
                    {data.projects.totalTasks > 0
                      ? `${Math.round((data.projects.completedTasks / data.projects.totalTasks) * 100)}% completion rate`
                      : "Completion rate unavailable (no tasks)"}
                  </div>
                </div>
                <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400 mb-1">Intelligence Reports</div>
                  <div className="text-2xl font-bold text-white">{data.projects.totalReports}</div>
                  <div className="text-xs text-slate-400 mt-1">
                    Persisted reports linked to workspace projects
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5">
                <h3 className="text-sm font-bold text-white mb-3">Projects by Status</h3>
                {data.projects.byStatus.length === 0 ? (
                  <p className="text-xs text-slate-400">No projects created in this organization yet.</p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {data.projects.byStatus.map((s) => (
                      <div key={s.status} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                        <p className="text-[11px] uppercase text-slate-400">{s.status}</p>
                        <p className="text-xl font-bold text-white mt-1">{s.count}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )
        )}
      </div>
    </ModuleLayout>
  );
}
