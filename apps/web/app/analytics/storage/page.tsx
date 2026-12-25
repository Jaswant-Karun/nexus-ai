"use client";

import { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { DateRangeToolbar } from "@/components/analytics/AnalyticsCharts";
import {
  ANALYTICS_SUBNAV,
  formatLatency,
  formatPct,
  type PlatformAnalyticsPayload,
} from "@/components/analytics/analytics-types";

export default function AnalyticsStoragePage() {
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
      else setError(json.error ?? "Failed to load storage & job analytics");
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
      title="Storage, Vector Chunks & Document Processing Jobs"
      subtitle="Organization-scoped storage footprint, indexed chunks, and background ingestion job telemetry"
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
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-24 rounded-2xl border border-slate-800 bg-slate-900/50 animate-pulse" />
            ))}
          </div>
        ) : (
          data && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400 mb-1">Storage Footprint</div>
                  <div className="text-2xl font-bold text-white font-mono">
                    {data.documentJobs.storageSizeGB} GB
                  </div>
                  <div className="text-xs text-emerald-400 mt-1">
                    {data.documentJobs.storageFiles} active files
                  </div>
                </div>
                <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400 mb-1">Indexed RAG Chunks</div>
                  <div className="text-2xl font-bold text-white font-mono">
                    {data.rag.totalChunks}
                  </div>
                  <div className="text-xs text-indigo-400 mt-1">
                    {data.rag.indexedDocs}/{data.rag.knowledgeDocs} docs indexed ({data.rag.failedDocs} failed)
                  </div>
                </div>
                <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400 mb-1">Document Jobs (Range)</div>
                  <div className="text-2xl font-bold text-white font-mono">
                    {data.documentJobs.totalJobs.current}
                  </div>
                  <div className="text-xs text-slate-400 mt-1">
                    {data.documentJobs.completed} done · {data.documentJobs.pending} pending · {data.documentJobs.failed} failed
                  </div>
                </div>
                <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400 mb-1">Job Duration & Failure</div>
                  <div className="text-2xl font-bold text-white font-mono">
                    {formatLatency(data.documentJobs.avgDurationMs.value)}
                  </div>
                  <div className="text-xs text-amber-400 mt-1">
                    Failure rate: {formatPct(data.documentJobs.failureRatePct.value)}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5">
                <h3 className="text-sm font-bold text-white mb-3">Document Jobs by Pipeline Stage</h3>
                {data.documentJobs.byType.length === 0 ? (
                  <p className="text-xs text-slate-400">No document-processing jobs recorded in this range.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {data.documentJobs.byType.map((j) => (
                      <div key={j.jobType} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs">
                        <div className="flex items-center justify-between font-bold text-white">
                          <span>{j.jobType}</span>
                          <span>{j.total} total</span>
                        </div>
                        <p className="mt-1 text-[11px] font-mono text-slate-400">
                          {j.completed} completed · {j.processing} running · {j.pending} queued · {j.failed} failed
                        </p>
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
