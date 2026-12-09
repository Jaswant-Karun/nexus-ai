"use client";

import { useCallback, useEffect, useState } from "react";

type AgentSpecRow = {
  type: string;
  name: string;
  version: string;
  category: string;
  responsibility: string;
  icon: string;
  enabled: boolean;
  temperature: number;
  permissions: string[];
  model_requirements: {
    default_model: string;
    preferred_task_type: string;
  };
  policy: {
    timeout_seconds: number;
    max_retries: number;
  };
  metrics: {
    total_runs: number;
    success_runs: number;
    failed_runs: number;
    total_tokens: number;
    total_cost_usd: number;
    avg_duration_ms: number;
    success_rate: number;
  };
};

type RegistryPayload = {
  active_provider?: string;
  active_model?: string;
  total?: number;
  agents?: AgentSpecRow[];
  summary_metrics?: {
    total_executions?: number;
    success_rate?: number;
  };
};

const AI_SVC_URL = process.env.NEXT_PUBLIC_AI_SVC_URL ?? "http://127.0.0.1:8001";

export default function AgentsPage() {
  const [registry, setRegistry] = useState<RegistryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingType, setUpdatingType] = useState<string | null>(null);

  const loadRegistry = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${AI_SVC_URL}/api/v1/agents/registry`, { cache: "no-store" });
      if (!res.ok) {
        setError(`AI Service responded with HTTP ${res.status}`);
        setRegistry(null);
      } else {
        setRegistry((await res.json()) as RegistryPayload);
      }
    } catch {
      setError("Unable to reach Python AI Service (port 8001) to load live agent registry.");
      setRegistry(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRegistry();
  }, [loadRegistry]);

  const toggleAgent = async (agent: AgentSpecRow) => {
    setUpdatingType(agent.type);
    try {
      const res = await fetch(`${AI_SVC_URL}/api/v1/agents/${encodeURIComponent(agent.type)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !agent.enabled }),
      });
      if (res.ok) {
        await loadRegistry();
      }
    } finally {
      setUpdatingType(null);
    }
  };

  const agents = registry?.agents ?? [];
  const enabledCount = agents.filter((a) => a.enabled).length;

  return (
    <main className="min-h-screen bg-[#090b12] p-4 text-slate-100 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-col gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">
              Agent Governance
            </p>
            <h1 className="mt-1.5 text-2xl font-black tracking-tight text-white sm:text-3xl">
              Specialized Agent Registry
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Live status, policies, permissions, and persisted execution metrics for all 13 NEXUS AI workers.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadRegistry()}
            disabled={loading}
            className="self-start rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20 disabled:opacity-50"
          >
            {loading ? "Refreshing..." : "Refresh Registry"}
          </button>
        </header>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
            <div className="text-xs text-slate-400">Registered Workers</div>
            <div className="mt-1 text-2xl font-bold text-white">
              {enabledCount} / {registry?.total ?? agents.length} Enabled
            </div>
            <div className="mt-1 text-xs text-cyan-300">
              Provider: {registry?.active_provider ?? "—"} ({registry?.active_model ?? "—"})
            </div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
            <div className="text-xs text-slate-400">Total Persisted Runs</div>
            <div className="mt-1 text-2xl font-bold text-white">
              {registry?.summary_metrics?.total_executions ?? 0}
            </div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
            <div className="text-xs text-slate-400">Fleet Success Rate</div>
            <div className="mt-1 text-2xl font-bold text-emerald-300">
              {(registry?.summary_metrics?.total_executions ?? 0) > 0
                ? `${registry?.summary_metrics?.success_rate ?? 0}%`
                : "No executions yet"}
            </div>
          </div>
        </section>

        {error && (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-950/40 p-4 text-sm text-rose-200">
            {error}
          </div>
        )}

        <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {agents.map((a) => (
            <div
              key={a.type}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-white/10 bg-slate-900/60 p-5"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span>{a.icon}</span>
                      <h2 className="text-base font-bold text-white">{a.name}</h2>
                      <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                        v{a.version}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">{a.responsibility}</p>
                  </div>
                  <button
                    type="button"
                    disabled={updatingType === a.type}
                    onClick={() => void toggleAgent(a)}
                    className={`shrink-0 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                      a.enabled
                        ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                        : "border-amber-500/30 bg-amber-500/15 text-amber-300"
                    }`}
                  >
                    {updatingType === a.type ? "..." : a.enabled ? "Enabled" : "Disabled"}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                  <span className="rounded border border-cyan-500/20 bg-cyan-500/10 px-2 py-0.5 font-mono text-cyan-300">
                    {a.model_requirements.default_model}
                  </span>
                  <span className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-slate-300">
                    timeout {a.policy.timeout_seconds}s / retries {a.policy.max_retries}
                  </span>
                  {a.permissions.map((p) => (
                    <span key={p} className="rounded bg-slate-800 px-2 py-0.5 font-mono text-slate-300">
                      {p}
                    </span>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2 border-t border-white/10 pt-3 text-xs">
                <div>
                  <div className="text-[10px] text-slate-500">Runs</div>
                  <div className="font-semibold text-white">{a.metrics.total_runs}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Success</div>
                  <div className="font-semibold text-emerald-300">
                    {a.metrics.total_runs > 0 ? `${a.metrics.success_rate}%` : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Avg ms</div>
                  <div className="font-semibold text-slate-200">{Math.round(a.metrics.avg_duration_ms)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Cost</div>
                  <div className="font-semibold text-slate-200">${a.metrics.total_cost_usd.toFixed(4)}</div>
                </div>
              </div>
            </div>
          ))}
        </section>
      </div>
    </main>
  );
}
