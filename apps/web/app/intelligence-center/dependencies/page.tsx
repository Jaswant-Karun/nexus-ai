"use client";

import { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { intelligenceSubnav } from "../_subnav";
import { authFetch } from "@/lib/auth-fetch";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, ShieldCheck, XCircle } from "lucide-react";

interface DependencyItem {
  feature: string;
  category: string;
  status: string;
  mandatory: boolean;
  local_replacement?: string;
  notes?: string;
}

interface DependenciesResponse {
  external_ai_required?: boolean;
  offline_ready_core?: boolean;
  summary?: Record<string, number>;
  dependencies?: DependencyItem[];
}

function statusPill(status: string) {
  const s = status.toLowerCase();
  if (s.includes("ready") || s.includes("local") || s.includes("removed")) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-300">
        <CheckCircle2 className="h-3 w-3" /> {status}
      </span>
    );
  }
  if (s.includes("unavailable") || s.includes("disabled") || s.includes("offline")) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
        <XCircle className="h-3 w-3" /> {status}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
      <AlertTriangle className="h-3 w-3" /> {status}
    </span>
  );
}

export default function DependencyStatusPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<DependenciesResponse | null>(null);

  const loadDeps = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch("/api/ai/api/v1/memory/dependencies", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setError(`Failed to load dependency audit (HTTP ${res.status}).`);
      } else {
        setData((await res.json()) as DependenciesResponse);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reach AI service.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDeps();
  }, [loadDeps]);

  const items = data?.dependencies ?? [];

  return (
    <ModuleLayout
      title="API Dependency & Offline Readiness"
      subtitle="Live audit of local capabilities, missing optional weights, and eliminated external AI API dependencies"
      subnav={intelligenceSubnav}
      actions={
        <button
          type="button"
          onClick={() => void loadDeps()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-dark-100"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Refresh Audit
        </button>
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-6 w-6 text-emerald-500" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                External AI API Independence:{" "}
                {data?.external_ai_required === false ? "Verified (0 External AI Keys Required)" : "Checking..."}
              </h2>
              <p className="text-xs text-slate-600 dark:text-dark-300">
                Core intelligence, 7 task models, AWSE, local RAG, and memory operate without cloud AI APIs.
              </p>
            </div>
          </div>
          {data?.summary && (
            <div className="flex flex-wrap gap-2 text-xs">
              {Object.entries(data.summary).map(([k, v]) => (
                <span
                  key={k}
                  className="rounded-lg bg-white/80 px-2.5 py-1 font-semibold text-slate-800 dark:bg-dark-950/70 dark:text-dark-100"
                >
                  {k}: {v}
                </span>
              ))}
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white dark:border-white/[0.08] dark:bg-dark-900/60">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/[0.07] dark:bg-white/[0.02] dark:text-dark-400">
              <tr>
                <th className="px-4 py-3">Feature</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Mandatory</th>
                <th className="px-4 py-3">Local Replacement / Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-white/[0.06]">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500 dark:text-dark-400">
                    Loading dependency inventory...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500 dark:text-dark-400">
                    No dependency records returned.
                  </td>
                </tr>
              ) : (
                items.map((item, idx) => (
                  <tr key={`${item.feature}-${idx}`} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{item.feature}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-dark-300">{item.category}</td>
                    <td className="px-4 py-3">{statusPill(item.status)}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-dark-300">
                      {item.mandatory ? "Yes" : "Optional"}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-dark-300">
                      {item.local_replacement || item.notes || "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </ModuleLayout>
  );
}
