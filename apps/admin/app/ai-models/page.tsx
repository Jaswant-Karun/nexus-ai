"use client";

import { useCallback, useEffect, useState } from "react";

type ServiceProviderHealth = {
  provider: string;
  name: string;
  configured: boolean;
  available: boolean;
  verified: boolean;
  requires_api_key: boolean;
  env_key: string;
  status: string;
  latency_ms: number | null;
  error?: string | null;
  models?: string[];
};

type UsageProviderStats = {
  provider: string;
  requests: number;
  success_count: number;
  failure_count: number;
  total_tokens: number;
  cost_usd: number;
  avg_latency_ms?: number;
};

type AiServiceHealthResponse = {
  status: string;
  priority: string[];
  providers: ServiceProviderHealth[];
  usage?: {
    totals?: {
      requests?: number;
      success_count?: number;
      failure_count?: number;
      total_tokens?: number;
      cost_usd?: number;
    };
    by_provider?: UsageProviderStats[];
  };
};

type WebCatalogResponse = {
  auto: boolean;
  anyAvailable: boolean;
  primaryProvider?: string;
  priority?: string[];
  providers?: Array<{
    id: string;
    name: string;
    available: boolean;
    verified?: boolean;
    status?: string;
    latencyMs?: number;
    models: Array<{
      id: string;
      name: string;
      provider: string;
      apiModel: string;
      contextWindow: number;
      costPer1kIn: number;
      costPer1kOut: number;
      capabilities: string[];
      tier: string;
    }>;
  }>;
};

const AI_SVC_URL = process.env.NEXT_PUBLIC_AI_SVC_URL ?? "http://127.0.0.1:8001";
const WEB_URL = process.env.NEXT_PUBLIC_WEB_URL ?? "http://127.0.0.1:3000";

function badgeClasses(status: string, available: boolean): string {
  if (available || status === "healthy" || status === "configured") {
    return "border-emerald-500/30 bg-emerald-500/15 text-emerald-300";
  }
  if (status === "unreachable" || status === "degraded") {
    return "border-amber-500/30 bg-amber-500/15 text-amber-300";
  }
  return "border-slate-500/30 bg-slate-500/15 text-slate-300";
}

export default function AdminAiModelsPage() {
  const [aiHealth, setAiHealth] = useState<AiServiceHealthResponse | null>(null);
  const [webCatalog, setWebCatalog] = useState<WebCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    let anyLoaded = false;

    const [aiRes, webRes] = await Promise.allSettled([
      fetch(`${AI_SVC_URL}/api/v1/models/health?live=true`, { cache: "no-store" }),
      fetch(`${WEB_URL}/api/models`, { cache: "no-store" }),
    ]);

    if (aiRes.status === "fulfilled" && aiRes.value.ok) {
      setAiHealth((await aiRes.value.json()) as AiServiceHealthResponse);
      anyLoaded = true;
    } else {
      setAiHealth(null);
    }

    if (webRes.status === "fulfilled" && webRes.value.ok) {
      setWebCatalog((await webRes.value.json()) as WebCatalogResponse);
      anyLoaded = true;
    } else {
      setWebCatalog(null);
    }

    if (!anyLoaded) {
      setError(
        "Unable to reach AI Service (port 8001) or Web API (port 3000). Verify both services are running.",
      );
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const priority = aiHealth?.priority ?? webCatalog?.priority ?? [];
  const pythonProviders = aiHealth?.providers ?? [];
  const webProviders = webCatalog?.providers ?? [];
  const usageProviders = aiHealth?.usage?.by_provider ?? [];

  return (
    <main className="min-h-screen bg-[#090b12] p-4 text-slate-100 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-col gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">
              AI Governance
            </p>
            <h1 className="mt-1.5 text-2xl font-black tracking-tight text-white sm:text-3xl">
              Model Routing &amp; Provider Health
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Live status across Python AI Service and Web Multi-Model Gateway without exposing API credentials.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm font-medium text-white transition hover:bg-white/10 disabled:opacity-50"
          >
            {loading ? "Checking…" : "Refresh Status"}
          </button>
        </header>

        {loading && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="h-36 animate-pulse rounded-2xl border border-white/10 bg-[#111521]" />
            ))}
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5">
            <h2 className="text-base font-semibold text-rose-200">Provider Health Unavailable</h2>
            <p className="mt-1 text-sm text-rose-300/90">{error}</p>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="mt-4 inline-flex min-h-[40px] items-center rounded-xl bg-rose-500/20 px-4 py-2 text-sm font-medium text-rose-100 hover:bg-rose-500/30"
            >
              Retry Connection
            </button>
          </div>
        )}

        {!loading && !error && (
          <>
            {/* Overview Metrics */}
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-2xl border border-white/10 bg-[#111521] p-5">
                <p className="text-xs text-slate-400">Routing Priority</p>
                <p className="mt-2 break-words text-sm font-bold capitalize text-cyan-300">
                  {priority.length > 0 ? priority.join(" -> ") : "Unverified"}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#111521] p-5">
                <p className="text-xs text-slate-400">AI Service Providers</p>
                <p className="mt-2 text-2xl font-bold text-white">
                  {pythonProviders.filter((p) => p.available).length} / {pythonProviders.length}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Status: {aiHealth?.status ?? "Offline"}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#111521] p-5">
                <p className="text-xs text-slate-400">Web Gateway Providers</p>
                <p className="mt-2 text-2xl font-bold text-white">
                  {webProviders.filter((p) => p.available).length} / {webProviders.length}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Primary: {webCatalog?.primaryProvider ?? "Unavailable"}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#111521] p-5">
                <p className="text-xs text-slate-400">AI Service Token Spend</p>
                <p className="mt-2 text-2xl font-bold text-white">
                  ${(aiHealth?.usage?.totals?.cost_usd ?? 0).toFixed(4)}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  {(aiHealth?.usage?.totals?.total_tokens ?? 0).toLocaleString()} tokens ({aiHealth?.usage?.totals?.requests ?? 0} calls)
                </p>
              </div>
            </section>

            {/* Python AI Service Providers */}
            <section className="rounded-2xl border border-white/10 bg-[#111521] p-5">
              <h2 className="mb-4 text-lg font-bold text-white">AI Service Providers (Backend Engine)</h2>
              {pythonProviders.length === 0 ? (
                <p className="text-sm text-slate-400">
                  AI Service did not respond or is running offline.
                </p>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {pythonProviders.map((p) => (
                    <div key={p.provider} className="rounded-xl border border-white/10 bg-black/25 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-white">{p.name}</div>
                          <div className="text-xs text-slate-400">Env: {p.env_key}</div>
                        </div>
                        <span className={`rounded-full border px-2.5 py-0.5 text-xs ${badgeClasses(p.status, p.available)}`}>
                          {p.status}
                        </span>
                      </div>
                      <div className="mt-3 text-xs text-slate-300">
                        {p.configured
                          ? "Credentials configured on server (secret masked)"
                          : p.requires_api_key
                            ? `Missing ${p.env_key}`
                            : p.error || "Local daemon not active"}
                      </div>
                      <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
                        <span>{p.models?.length ?? 0} model(s)</span>
                        <span>{p.latency_ms !== null ? `${p.latency_ms} ms` : "Passive check"}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Web Catalog & Model Capabilities */}
            {webProviders.length > 0 && (
              <section className="rounded-2xl border border-white/10 bg-[#111521] p-5">
                <h2 className="mb-4 text-lg font-bold text-white">Web Gateway Model Registry</h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {webProviders.flatMap((prov) =>
                    prov.models.map((m) => (
                      <div key={m.id} className="rounded-xl border border-white/10 bg-black/25 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-semibold text-white">{m.name}</div>
                            <div className="text-xs text-slate-400">
                              {prov.name} · {m.apiModel}
                            </div>
                          </div>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] ${badgeClasses(
                              prov.available ? "healthy" : "unconfigured",
                              prov.available,
                            )}`}
                          >
                            {prov.available ? "Ready" : "Unavailable"}
                          </span>
                        </div>
                        <div className="mt-2 text-xs text-slate-300">
                          Tier: <span className="capitalize">{m.tier}</span> · Context:{" "}
                          {m.contextWindow.toLocaleString()}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {m.capabilities.map((c) => (
                            <span key={c} className="rounded bg-white/5 px-1.5 py-0.5 text-[11px] text-slate-300">
                              {c}
                            </span>
                          ))}
                        </div>
                      </div>
                    )),
                  )}
                </div>
              </section>
            )}

            {/* Usage Telemetry */}
            {usageProviders.length > 0 && (
              <section className="rounded-2xl border border-white/10 bg-[#111521] p-5">
                <h2 className="mb-3 text-lg font-bold text-white">Per-Provider Usage Telemetry</h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {usageProviders.map((stats) => (
                    <div key={stats.provider} className="rounded-xl border border-white/10 bg-black/25 p-4 text-xs">
                      <div className="font-semibold capitalize text-white">{stats.provider}</div>
                      <div className="mt-2 grid grid-cols-2 gap-1.5 text-slate-300">
                        <div>Calls: {stats.requests}</div>
                        <div>Tokens: {stats.total_tokens.toLocaleString()}</div>
                        <div>Cost: ${stats.cost_usd.toFixed(5)}</div>
                        <div>Avg: {stats.avg_latency_ms ?? 0} ms</div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
