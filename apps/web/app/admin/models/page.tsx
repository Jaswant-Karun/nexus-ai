"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

type ModelItem = {
  id: string;
  name: string;
  provider: string;
  apiModel: string;
  contextWindow: number;
  costPer1kIn: number;
  costPer1kOut: number;
  capabilities: string[];
  tier: string;
  supportsJson?: boolean;
  supportsStreaming?: boolean;
};

type ProviderRow = {
  id: string;
  name: string;
  envKey: string;
  baseUrl: string;
  requiresApiKey: boolean;
  configured: boolean;
  available: boolean;
  verified: boolean;
  status: "healthy" | "configured" | "unreachable" | "unconfigured" | "disabled";
  latencyMs: number | null;
  credentialStatus: string;
  models: ModelItem[];
};

type UsageRow = {
  provider: string;
  model: string;
  calls: number;
  totalTokens: number;
  estimatedCostUsd: number;
  avgLatencyMs: number;
  errorCount: number;
};

type AdminModelsPayload = {
  primaryProvider: string;
  fallbackProviders: string[];
  priority: string[];
  anyAvailable: boolean;
  providers: ProviderRow[];
  usage: {
    summary: UsageRow[];
    recent: Array<{
      provider: string;
      model: string;
      totalTokens: number;
      estimatedCostUsd: number;
      latencyMs: number;
      success: boolean;
      error?: string;
      timestamp: number;
    }>;
  };
};

function StatusBadge({ status }: { status: ProviderRow["status"] }) {
  const styles: Record<ProviderRow["status"], string> = {
    healthy: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
    configured: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
    unreachable: "border-amber-500/30 bg-amber-500/15 text-amber-300",
    disabled: "border-slate-500/30 bg-slate-500/15 text-slate-300",
    unconfigured: "border-rose-500/30 bg-rose-500/15 text-rose-300",
  };
  const label: Record<ProviderRow["status"], string> = {
    healthy: "Live & Healthy",
    configured: "Configured",
    unreachable: "Unreachable",
    disabled: "Disabled",
    unconfigured: "Not Configured",
  };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label[status]}
    </span>
  );
}

export default function AdminModelsPage() {
  const [data, setData] = useState<AdminModelsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadModels = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/admin/models", {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || `Failed to load provider health (${res.status})`);
      }
      setData(json.data as AdminModelsPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch model registry.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadModels();
  }, [loadModels]);

  const providers = data?.providers ?? [];
  const allModels = providers.flatMap((p) =>
    p.models.map((m) => ({ ...m, providerAvailable: p.available, providerStatus: p.status })),
  );
  const totalUsageCalls = (data?.usage.summary ?? []).reduce((acc, u) => acc + u.calls, 0);
  const totalCostUsd = (data?.usage.summary ?? []).reduce((acc, u) => acc + u.estimatedCostUsd, 0);

  return (
    <div className="min-h-screen bg-[#08080c] px-4 py-6 text-slate-100 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Header */}
        <header className="flex flex-col gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-cyan-400">
              <Link href="/dashboard" className="hover:underline">Dashboard</Link>
              <span className="text-slate-600">/</span>
              <span>Admin Model Health</span>
            </div>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              AI Providers &amp; Model Registry
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Live provider readiness, fallback priority chain, and usage metrics. API credentials remain hidden on the server.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadModels(true)}
              disabled={loading || refreshing}
              className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm font-medium text-white transition hover:bg-white/10 disabled:opacity-50"
            >
              {refreshing ? "Probing…" : "Refresh Health"}
            </button>
          </div>
        </header>

        {/* Loading State */}
        {loading && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((idx) => (
              <div key={idx} className="h-44 animate-pulse rounded-2xl border border-white/10 bg-[#11121a] p-5" />
            ))}
          </div>
        )}

        {/* Error State */}
        {!loading && error && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5">
            <h2 className="text-base font-semibold text-rose-200">Unable to load AI provider status</h2>
            <p className="mt-1 text-sm text-rose-300/90">{error}</p>
            <button
              type="button"
              onClick={() => void loadModels()}
              className="mt-4 inline-flex min-h-[40px] items-center rounded-xl bg-rose-500/20 px-4 py-2 text-sm font-medium text-rose-100 hover:bg-rose-500/30"
            >
              Retry
            </button>
          </div>
        )}

        {/* Loaded Content */}
        {!loading && !error && data && (
          <>
            {/* Routing Priority & Summary Banner */}
            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-white/10 bg-[#11121a] p-4">
                <p className="text-xs uppercase tracking-wider text-slate-400">Primary Provider</p>
                <p className="mt-2 text-xl font-bold capitalize text-white">{data.primaryProvider}</p>
                <p className="mt-1 text-xs text-slate-400">
                  {data.anyAvailable ? "At least 1 provider active" : "No provider verified"}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#11121a] p-4 sm:col-span-2 lg:col-span-1">
                <p className="text-xs uppercase tracking-wider text-slate-400">Fallback Chain</p>
                <p className="mt-2 break-words text-sm font-semibold capitalize text-cyan-300">
                  {data.priority.join(" -> ")}
                </p>
                <p className="mt-1 text-xs text-slate-400">Auto-routes on 429 / 5xx / timeout</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#11121a] p-4">
                <p className="text-xs uppercase tracking-wider text-slate-400">Verified Providers</p>
                <p className="mt-2 text-xl font-bold text-white">
                  {providers.filter((p) => p.available).length} / {providers.length}
                </p>
                <p className="mt-1 text-xs text-slate-400">{allModels.length} registered models</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#11121a] p-4">
                <p className="text-xs uppercase tracking-wider text-slate-400">Session Usage &amp; Cost</p>
                <p className="mt-2 text-xl font-bold text-white">
                  ${totalCostUsd.toFixed(4)}
                </p>
                <p className="mt-1 text-xs text-slate-400">{totalUsageCalls} recorded calls</p>
              </div>
            </section>

            {/* Provider Status Cards */}
            <section>
              <h2 className="mb-3 text-lg font-semibold text-white">Configured Providers</h2>
              {providers.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-[#11121a] p-6 text-sm text-slate-400">
                  No providers registered.
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {providers.map((provider) => (
                    <article
                      key={provider.id}
                      className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#11121a] p-5"
                    >
                      <div>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h3 className="text-base font-bold text-white">{provider.name}</h3>
                            <p className="mt-0.5 text-xs text-slate-400">
                              Env: <code className="text-slate-300">{provider.envKey}</code>
                            </p>
                          </div>
                          <StatusBadge status={provider.status} />
                        </div>

                        <p className="mt-3 break-words rounded-xl border border-white/5 bg-black/25 px-3 py-2 text-xs text-slate-300">
                          {provider.credentialStatus}
                        </p>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-3 text-xs text-slate-400">
                        <span>{provider.models.length} model(s)</span>
                        <span>
                          {provider.latencyMs !== null ? `${provider.latencyMs} ms probe` : provider.requiresApiKey ? "Key check" : "Local"}
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            {/* Model Capability Matrix */}
            <section className="rounded-2xl border border-white/10 bg-[#11121a] p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-white">Model Catalog &amp; Capabilities</h2>
                <span className="text-xs text-slate-400">{allModels.length} total models</span>
              </div>

              {/* Desktop / Tablet Table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-xs uppercase text-slate-400">
                      <th className="py-2.5 pr-4">Model</th>
                      <th className="py-2.5 pr-4">Provider</th>
                      <th className="py-2.5 pr-4">Tier</th>
                      <th className="py-2.5 pr-4">Context</th>
                      <th className="py-2.5 pr-4">Cost ($ / 1k in · out)</th>
                      <th className="py-2.5 pr-4">Capabilities</th>
                      <th className="py-2.5">State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {allModels.map((m) => (
                      <tr key={m.id} className="hover:bg-white/[0.02]">
                        <td className="py-3 pr-4">
                          <div className="font-medium text-white">{m.name}</div>
                          <div className="text-xs text-slate-400">{m.apiModel}</div>
                        </td>
                        <td className="py-3 pr-4 capitalize text-slate-300">{m.provider}</td>
                        <td className="py-3 pr-4 capitalize text-slate-300">{m.tier}</td>
                        <td className="py-3 pr-4 text-slate-300">{m.contextWindow.toLocaleString()}</td>
                        <td className="py-3 pr-4 text-slate-300">
                          ${m.costPer1kIn.toFixed(5)} · ${m.costPer1kOut.toFixed(5)}
                        </td>
                        <td className="py-3 pr-4">
                          <div className="flex flex-wrap gap-1">
                            {m.capabilities.map((cap) => (
                              <span key={cap} className="rounded bg-white/5 px-1.5 py-0.5 text-[11px] text-slate-300">
                                {cap}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="py-3">
                          <span className={m.providerAvailable ? "text-xs font-medium text-emerald-400" : "text-xs text-slate-500"}>
                            {m.providerAvailable ? "Available" : "Unavailable"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card Stack */}
              <div className="space-y-3 md:hidden">
                {allModels.map((m) => (
                  <div key={m.id} className="rounded-xl border border-white/10 bg-black/25 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-white">{m.name}</div>
                        <div className="text-xs text-slate-400">
                          {m.provider} · {m.apiModel}
                        </div>
                      </div>
                      <span className={m.providerAvailable ? "text-xs font-medium text-emerald-400" : "text-xs text-slate-500"}>
                        {m.providerAvailable ? "Available" : "Unavailable"}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5 text-xs text-slate-300">
                      <span>Ctx: {m.contextWindow.toLocaleString()}</span>
                      <span>·</span>
                      <span>In ${m.costPer1kIn.toFixed(5)}</span>
                      <span>·</span>
                      <span>Out ${m.costPer1kOut.toFixed(5)}</span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {m.capabilities.map((cap) => (
                        <span key={cap} className="rounded bg-white/5 px-1.5 py-0.5 text-[11px] text-slate-300">
                          {cap}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Token & Cost Breakdown */}
            <section className="rounded-2xl border border-white/10 bg-[#11121a] p-5">
              <h2 className="mb-3 text-lg font-semibold text-white">Runtime Usage &amp; Cost Tracking</h2>
              {data.usage.summary.length === 0 ? (
                <p className="text-sm text-slate-400">
                  No model completions recorded in this server process yet. Trigger a chat or workflow run to populate usage telemetry.
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {data.usage.summary.map((row) => (
                    <div key={`${row.provider}:${row.model}`} className="rounded-xl border border-white/10 bg-black/25 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white">{row.model}</span>
                        <span className="text-xs capitalize text-cyan-300">{row.provider}</span>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-slate-300">
                        <div>Calls: {row.calls}</div>
                        <div>Tokens: {row.totalTokens.toLocaleString()}</div>
                        <div>Cost: ${row.estimatedCostUsd.toFixed(5)}</div>
                        <div>Avg: {row.avgLatencyMs} ms</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
