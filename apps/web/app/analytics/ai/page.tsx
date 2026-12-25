"use client";

import { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import {
  DateRangeToolbar,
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

export default function AnalyticsAiPage() {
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
      else setError(json.error ?? "Failed to load AI analytics");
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
      title="AI Models & Inference Analytics"
      subtitle="Persisted token consumption, latency percentiles, error rates, and cost attribution across all providers"
      subnav={ANALYTICS_SUBNAV}
      actions={
        <DateRangeToolbar
          range={range}
          from=""
          to=""
          loading={loading}
          onRangeChange={(p) => setRange(p)}
          onRefresh={() => void load(range)}
          exportUrl={`/api/analytics?range=${encodeURIComponent(range)}&format=csv`}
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
                  <div className="text-xs text-slate-400">AI Requests</div>
                  <div className="text-2xl font-bold text-white mt-1">
                    {formatCompact(data.ai.requests.current)}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    {data.ai.successCount} ok · {data.ai.failureCount} failed
                  </div>
                </div>
                <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400">Total Tokens</div>
                  <div className="text-2xl font-bold text-white mt-1">
                    {formatCompact(data.ai.totalTokens.current)}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    {formatCompact(data.ai.promptTokens)} in / {formatCompact(data.ai.completionTokens)} out
                  </div>
                </div>
                <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400">Estimated Cost</div>
                  <div className="text-2xl font-bold text-emerald-400 mt-1">
                    {formatUsd(data.ai.estimatedCostUsd.current)}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    Avg/req:{" "}
                    {data.ai.avgCostPerRequestUsd.value === null
                      ? "Unavailable"
                      : formatUsd(data.ai.avgCostPerRequestUsd.value)}
                  </div>
                </div>
                <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400">Latency & Error Rate</div>
                  <div className="text-2xl font-bold text-white mt-1">
                    {formatLatency(data.ai.avgLatencyMs.value)}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    P95: {formatLatency(data.ai.p95LatencyMs)} · Err: {formatPct(data.ai.errorRatePct.value)}
                  </div>
                </div>
              </div>

              <ProviderMixPanel providers={data.ai.byProvider} />

              <div className="rounded-2xl border border-slate-800 bg-slate-900/40 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white">Model Invocations & Spend Summary</h3>
                  <span className="text-xs text-slate-400">{data.ai.byModel.length} model(s)</span>
                </div>

                {data.ai.byModel.length === 0 ? (
                  <p className="px-5 py-8 text-xs text-slate-400">
                    No model requests recorded in this range.
                  </p>
                ) : (
                  <>
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-900/80 text-slate-400 border-b border-slate-800 font-mono uppercase">
                          <tr>
                            <th className="px-5 py-3">Model</th>
                            <th className="px-5 py-3">Requests</th>
                            <th className="px-5 py-3">Prompt Tokens</th>
                            <th className="px-5 py-3">Completion Tokens</th>
                            <th className="px-5 py-3">Est. Cost</th>
                            <th className="px-5 py-3">Mean / P95 Latency</th>
                            <th className="px-5 py-3">Error Rate</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60 text-slate-300">
                          {data.ai.byModel.map((m) => (
                            <tr key={`${m.provider}-${m.model}`} className="hover:bg-slate-800/40">
                              <td className="px-5 py-3.5 font-bold text-white">
                                {m.model}{" "}
                                <span className="ml-1 text-[10px] uppercase text-slate-400">
                                  ({m.provider})
                                </span>
                              </td>
                              <td className="px-5 py-3.5 font-mono">{m.requests}</td>
                              <td className="px-5 py-3.5 font-mono">{formatCompact(m.promptTokens)}</td>
                              <td className="px-5 py-3.5 font-mono">{formatCompact(m.completionTokens)}</td>
                              <td className="px-5 py-3.5 font-mono text-emerald-400 font-semibold">
                                {formatUsd(m.costUsd)}
                              </td>
                              <td className="px-5 py-3.5 font-mono">
                                {formatLatency(m.avgLatencyMs)} / {formatLatency(m.p95LatencyMs)}
                              </td>
                              <td className="px-5 py-3.5 font-mono">{formatPct(m.errorRatePct)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="grid grid-cols-1 gap-2 p-4 md:hidden">
                      {data.ai.byModel.map((m) => (
                        <div
                          key={`${m.provider}-${m.model}`}
                          className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs space-y-1.5"
                        >
                          <div className="flex items-center justify-between font-bold text-white">
                            <span>{m.model}</span>
                            <span className="text-emerald-400 font-mono">{formatUsd(m.costUsd)}</span>
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-mono text-slate-400">
                            <span>{m.provider.toUpperCase()}</span>
                            <span>{m.requests} req</span>
                            <span>{formatCompact(m.totalTokens)} tok</span>
                            <span>{formatLatency(m.avgLatencyMs)}</span>
                            <span>Err: {formatPct(m.errorRatePct)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>

              <PricingAssumptionsCard
                methodology={data.pricingAssumptions.methodology}
                models={data.pricingAssumptions.models}
              />
            </>
          )
        )}
      </div>
    </ModuleLayout>
  );
}
