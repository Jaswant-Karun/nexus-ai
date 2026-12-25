"use client";

import { useState } from "react";
import Link from "next/link";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { Download, FileSpreadsheet, FileJson, ArrowLeft } from "lucide-react";
import { ANALYTICS_SUBNAV } from "@/components/analytics/analytics-types";
import { RANGE_OPTIONS } from "@/components/analytics/AnalyticsCharts";

export default function AnalyticsExportPage() {
  const [range, setRange] = useState("30d");
  const [downloading, setDownloading] = useState<"csv" | "json" | null>(null);
  const [error, setError] = useState("");

  const handleDownload = async (format: "csv" | "json") => {
    setDownloading(format);
    setError("");
    try {
      const res = await fetch(
        `/api/analytics?range=${encodeURIComponent(range)}&format=${format}`,
        { cache: "no-store" },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `Export failed (HTTP ${res.status})`);
      }
      const text = await res.text();
      const blob = new Blob([text], {
        type: format === "csv" ? "text/csv;charset=utf-8" : "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `nexus-analytics-${range}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed");
    } finally {
      setDownloading(null);
    }
  };

  return (
    <ModuleLayout
      title="Export Analytics Telemetry Data"
      subtitle="Export real PostgreSQL usage metrics, time-series buckets, workflow & agent statistics, and latency data"
      subnav={ANALYTICS_SUBNAV}
      actions={
        <Link
          href="/analytics"
          className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 transition-all flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Analytics
        </Link>
      }
    >
      <div className="max-w-2xl mx-auto space-y-5">
        <div className="p-5 sm:p-6 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-bold text-white">Select Time Window & Format</h3>
            <div className="flex flex-wrap gap-1 rounded-xl border border-slate-700 bg-slate-950 p-1">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRange(opt.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                    range === opt.id
                      ? "bg-brand-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            Exports verified PostgreSQL telemetry including users, projects, conversations, AI requests, token consumption, estimated cost, latency percentiles, error rates, workflow runs, agent runs, RAG queries, and document-processing jobs.
          </p>

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => void handleDownload("csv")}
              disabled={downloading !== null}
              className="py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs transition-all shadow flex items-center justify-center gap-2"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <Download className="w-3.5 h-3.5" />
              {downloading === "csv" ? "Generating CSV..." : "Download CSV"}
            </button>

            <button
              type="button"
              onClick={() => void handleDownload("json")}
              disabled={downloading !== null}
              className="py-3 px-4 rounded-xl bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white font-semibold text-xs transition-all shadow flex items-center justify-center gap-2"
            >
              <FileJson className="w-4 h-4" />
              <Download className="w-3.5 h-3.5" />
              {downloading === "json" ? "Generating JSON..." : "Download Full JSON"}
            </button>
          </div>
        </div>
      </div>
    </ModuleLayout>
  );
}
