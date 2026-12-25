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

export default function AnalyticsSearchPage() {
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
      else setError(json.error ?? "Failed to load RAG & Search analytics");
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
      title="RAG Usage & Search Engine Analytics"
      subtitle="Live retrieval volume, grounded Q&A rate, zero-hit discovery gaps, and retrieval latency"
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
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                <div className="text-xs text-slate-400 mb-1">RAG Queries (Window)</div>
                <div className="text-2xl font-bold text-white font-mono">
                  {data.rag.queries.current}
                </div>
                <div className="text-xs text-emerald-400 mt-1">
                  {data.rag.searchQueries} search · {data.rag.qaRequests} QA · {data.rag.chatRetrievals} chat
                </div>
              </div>
              <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                <div className="text-xs text-slate-400 mb-1">Mean Retrieval Latency</div>
                <div className="text-2xl font-bold text-white font-mono">
                  {formatLatency(data.rag.avgLatencyMs.value)}
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  Avg hits/query: {data.rag.avgHitsPerQuery ?? "Unavailable"}
                </div>
              </div>
              <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                <div className="text-xs text-slate-400 mb-1">Zero-Result Gap Rate</div>
                <div className="text-2xl font-bold text-white font-mono">
                  {formatPct(data.rag.zeroHitRatePct.value)}
                </div>
                <div className="text-xs text-indigo-400 mt-1">
                  {data.rag.zeroHitCount} zero-hit queries · Grounded QA:{" "}
                  {formatPct(data.rag.groundedQaRatePct.value)}
                </div>
              </div>
              <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                <div className="text-xs text-slate-400 mb-1">Unified Search Queries</div>
                <div className="text-2xl font-bold text-white font-mono">
                  {data.rag.webSearchQueries}
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  Logged in SearchLog for this range
                </div>
              </div>
            </div>
          )
        )}
      </div>
    </ModuleLayout>
  );
}
