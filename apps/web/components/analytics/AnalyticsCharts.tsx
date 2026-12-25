"use client";

import React, { useState } from "react";
import { cn } from "@/lib/utils";
import type {
  NullableRateMetric,
  PricingAssumption,
  TimeSeriesPoint,
} from "./analytics-types";
import { formatCompact, formatUsd } from "./analytics-types";

export const RANGE_OPTIONS = [
  { id: "24h", label: "24H" },
  { id: "7d", label: "7D" },
  { id: "30d", label: "30D" },
  { id: "90d", label: "90D" },
  { id: "all", label: "All" },
] as const;

export function DateRangeToolbar({
  range,
  from,
  to,
  onRangeChange,
  onCustomRangeApply,
  onRefresh,
  loading,
  exportUrl,
}: {
  range: string;
  from: string;
  to: string;
  onRangeChange: (preset: string) => void;
  onCustomRangeApply?: (customFrom: string, customTo: string) => void;
  onRefresh?: () => void;
  loading?: boolean;
  exportUrl?: string;
}) {
  const [showCustom, setShowCustom] = useState(range === "custom");
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);

  return (
    <div className="flex flex-col gap-2 w-full lg:w-auto">
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="Date range presets"
          className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 dark:border-white/[0.08] dark:bg-dark-900/70"
        >
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setShowCustom(false);
                onRangeChange(opt.id);
              }}
              className={cn(
                "px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors",
                range === opt.id && !showCustom
                  ? "bg-brand-600 text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]",
              )}
            >
              {opt.label}
            </button>
          ))}
          {onCustomRangeApply && (
            <button
              type="button"
              onClick={() => setShowCustom((v) => !v)}
              className={cn(
                "px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors",
                showCustom || range === "custom"
                  ? "bg-brand-600 text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]",
              )}
            >
              Custom
            </button>
          )}
        </div>

        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.08] dark:bg-dark-900/70 dark:text-slate-200 dark:hover:bg-white/[0.06]"
          >
            {loading ? "Refreshing..." : "↻ Refresh"}
          </button>
        )}

        {exportUrl && (
          <a
            href={exportUrl}
            className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
          >
            ↓ CSV
          </a>
        )}
      </div>

      {showCustom && onCustomRangeApply && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 dark:border-white/[0.08] dark:bg-dark-900/70">
          <label className="text-[11px] text-slate-500 dark:text-slate-400">
            From
            <input
              type="date"
              value={draftFrom}
              onChange={(e) => setDraftFrom(e.target.value)}
              className="ml-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-900 dark:border-white/10 dark:bg-dark-950 dark:text-white"
            />
          </label>
          <label className="text-[11px] text-slate-500 dark:text-slate-400">
            To
            <input
              type="date"
              value={draftTo}
              onChange={(e) => setDraftTo(e.target.value)}
              className="ml-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-900 dark:border-white/10 dark:bg-dark-950 dark:text-white"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              if (draftFrom && draftTo) {
                onCustomRangeApply(draftFrom, draftTo);
              }
            }}
            className="rounded-lg bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-500"
          >
            Apply
          </button>
        </div>
      )}
    </div>
  );
}

export function DeltaBadge({
  deltaPct,
  previous,
  invertColors = false,
  note,
}: {
  deltaPct: number | null;
  previous: number | null;
  invertColors?: boolean;
  note?: string;
}) {
  if (deltaPct === null) {
    return (
      <span
        title={note ?? "No prior baseline available"}
        className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-400"
      >
        {previous === 0 ? "vs 0 prior" : "No baseline"}
      </span>
    );
  }

  const positiveIsGood = !invertColors;
  const isPositive = deltaPct > 0;
  const isGood = deltaPct === 0 ? null : positiveIsGood ? isPositive : !isPositive;

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold border",
        isGood === null
          ? "border-slate-200 bg-slate-100 text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300"
          : isGood
            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
      )}
    >
      {deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`}
    </span>
  );
}

export function AvailabilityBadge({
  metric,
  unit = "",
}: {
  metric: NullableRateMetric;
  unit?: string;
}) {
  if (metric.availability === "unavailable" || metric.value === null) {
    return (
      <span
        title={metric.note ?? "Insufficient samples"}
        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300"
      >
        Unavailable
      </span>
    );
  }
  return (
    <span className="font-extrabold text-slate-900 dark:text-white">
      {metric.value}
      {unit}
    </span>
  );
}

export function ActivityTrendChart({
  series,
  title = "Platform Activity Trend",
}: {
  series: TimeSeriesPoint[];
  title?: string;
}) {
  const [metricView, setMetricView] = useState<"ai" | "workflows" | "rag">("ai");

  if (!series || series.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.08] dark:bg-dark-900/60">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          No time-series events recorded in this date range.
        </p>
      </div>
    );
  }

  // Condense to max 24 visual columns cleanly on desktop and 14 on mobile so labels never crowd
  const maxBars = 24;
  const step = Math.max(1, Math.ceil(series.length / maxBars));
  const bars = series.filter((_, idx) => idx % step === 0 || idx === series.length - 1);

  const values = bars.map((pt) => {
    if (metricView === "ai") return pt.aiRequests;
    if (metricView === "workflows") return pt.workflowSuccess + pt.workflowFailed;
    return pt.ragQueries + pt.agentRuns;
  });
  const maxVal = Math.max(1, ...values);
  const hasAny = values.some((v) => v > 0);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm dark:border-white/[0.08] dark:bg-dark-900/60">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Persisted PostgreSQL events across selected timeframe
          </p>
        </div>

        <div className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-white/[0.06] dark:bg-dark-950/60">
          {[
            { id: "ai", label: "AI Requests" },
            { id: "workflows", label: "Workflows" },
            { id: "rag", label: "Agents & RAG" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMetricView(tab.id as "ai" | "workflows" | "rag")}
              className={cn(
                "px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors",
                metricView === tab.id
                  ? "bg-brand-600 text-white"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {!hasAny ? (
        <div className="h-36 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 dark:border-white/10 text-center px-4">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            0 events in selected window
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Switch date range or trigger an AI, workflow, agent, or RAG request to populate bars.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-end gap-1.5 h-36 pt-3">
            {bars.map((pt) => {
              const primary =
                metricView === "ai"
                  ? Math.max(0, pt.aiRequests - pt.aiErrors)
                  : metricView === "workflows"
                    ? pt.workflowSuccess
                    : pt.agentRuns;
              const secondary =
                metricView === "ai"
                  ? pt.aiErrors
                  : metricView === "workflows"
                    ? pt.workflowFailed
                    : pt.ragQueries;
              const total = primary + secondary;
              const heightPct = total > 0 ? Math.max(8, Math.round((total / maxVal) * 100)) : 3;
              const primaryShare = total > 0 ? Math.round((primary / total) * 100) : 100;

              return (
                <div
                  key={pt.bucket}
                  title={`${pt.label}: ${total} (${metricView === "ai" ? `${primary} ok, ${secondary} err` : metricView === "workflows" ? `${primary} ok, ${secondary} fail` : `${primary} agents, ${secondary} RAG`})`}
                  className="flex-1 min-w-[6px] h-full flex flex-col justify-end group"
                >
                  <div
                    className="w-full rounded-t-md overflow-hidden flex flex-col justify-end transition-all group-hover:opacity-90"
                    style={{ height: `${heightPct}%` }}
                  >
                    {secondary > 0 && (
                      <div
                        className={cn(
                          "w-full",
                          metricView === "rag" ? "bg-cyan-500" : "bg-rose-500",
                        )}
                        style={{ height: `${100 - primaryShare}%` }}
                      />
                    )}
                    <div
                      className={cn(
                        "w-full",
                        total === 0
                          ? "bg-slate-200 dark:bg-white/10"
                          : metricView === "ai"
                            ? "bg-brand-500"
                            : metricView === "workflows"
                              ? "bg-emerald-500"
                              : "bg-purple-500",
                      )}
                      style={{ height: total === 0 ? "100%" : `${primaryShare}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono">
            <span>{bars[0]?.label}</span>
            <span>{bars[Math.floor(bars.length / 2)]?.label}</span>
            <span>{bars[bars.length - 1]?.label}</span>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {metricView === "ai" && (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-brand-500" /> Successful AI calls
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" /> Failed AI calls
                </span>
              </>
            )}
            {metricView === "workflows" && (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Completed workflows
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" /> Failed workflows
                </span>
              </>
            )}
            {metricView === "rag" && (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-purple-500" /> Agent runs
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-cyan-500" /> RAG queries
                </span>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function ProviderMixPanel({
  providers,
}: {
  providers: Array<{
    provider: string;
    requests: number;
    totalTokens: number;
    costUsd: number;
    errorRatePct: number | null;
    avgLatencyMs: number | null;
  }>;
}) {
  const totalReqs = providers.reduce((s, p) => s + p.requests, 0);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm dark:border-white/[0.08] dark:bg-dark-900/60">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Provider & Model Utilization
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Tokens, cost attribution, latency & error rate
          </p>
        </div>
        <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
          {totalReqs} reqs
        </span>
      </div>

      {providers.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 dark:border-white/10 p-6 text-center">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No provider requests persisted in this range yet.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {providers.map((p) => {
            const share = totalReqs > 0 ? Math.round((p.requests / totalReqs) * 100) : 0;
            return (
              <div
                key={p.provider}
                className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-white/[0.05] dark:bg-dark-800/50"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
                    {p.provider}
                  </span>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                    <span>{p.requests} req</span>
                    <span>{formatCompact(p.totalTokens)} tok</span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                      {formatUsd(p.costUsd)}
                    </span>
                    <span>
                      {p.avgLatencyMs === null ? "Latency N/A" : `${p.avgLatencyMs}ms`}
                    </span>
                  </div>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-dark-950 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-brand-500 transition-all"
                    style={{ width: `${Math.max(4, share)}%` }}
                  />
                </div>
                <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                  <span>{share}% of request share</span>
                  <span>
                    Error rate: {p.errorRatePct === null ? "Unavailable" : `${p.errorRatePct}%`}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function PricingAssumptionsCard({
  methodology,
  models,
}: {
  methodology: string;
  models: PricingAssumption[];
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm dark:border-white/[0.08] dark:bg-dark-900/60 space-y-4">
      <div>
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Documented Cost & Pricing Assumptions
        </h3>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          {methodology}
        </p>
      </div>

      {/* Desktop table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500 dark:border-white/[0.06] dark:text-slate-400">
              <th className="py-2 pr-4">Model</th>
              <th className="py-2 pr-4">Provider</th>
              <th className="py-2 pr-4">Input / 1K</th>
              <th className="py-2 pr-4">Output / 1K</th>
              <th className="py-2">Billing Note</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-white/[0.04]">
            {models.map((m) => (
              <tr key={m.modelId}>
                <td className="py-2 pr-4 font-semibold text-slate-900 dark:text-white">{m.name}</td>
                <td className="py-2 pr-4 uppercase font-mono text-slate-600 dark:text-slate-300">
                  {m.provider}
                </td>
                <td className="py-2 pr-4 font-mono text-slate-700 dark:text-slate-200">
                  ${m.costPer1kInUsd}
                </td>
                <td className="py-2 pr-4 font-mono text-slate-700 dark:text-slate-200">
                  ${m.costPer1kOutUsd}
                </td>
                <td className="py-2 text-slate-500 dark:text-slate-400">{m.billingNote}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile stacked cards */}
      <div className="grid grid-cols-1 gap-2 md:hidden">
        {models.map((m) => (
          <div
            key={m.modelId}
            className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs dark:border-white/[0.06] dark:bg-dark-800/40"
          >
            <div className="flex items-center justify-between font-bold text-slate-900 dark:text-white">
              <span>{m.name}</span>
              <span className="uppercase font-mono text-[10px] text-brand-500">{m.provider}</span>
            </div>
            <div className="mt-1 flex items-center justify-between text-[11px] font-mono text-slate-600 dark:text-slate-300">
              <span>In: ${m.costPer1kInUsd}/1k</span>
              <span>Out: ${m.costPer1kOutUsd}/1k</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
