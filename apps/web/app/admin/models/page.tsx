"use client";

import { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { ADMIN_SUBNAV } from "@/lib/admin-ui";
import { RefreshCw, Save } from "lucide-react";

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

type ModelUsageRow = {
  provider: string;
  model: string;
  requests: number;
  totalTokens: number;
  costUsd: number;
  avgLatencyMs: number | null;
  errorRatePct: number | null;
};

type AdminModelsPayload = {
  primaryProvider: string;
  fallbackProviders: string[];
  priority: string[];
  anyAvailable: boolean;
  config?: {
    primaryProvider: string;
    fallbackProviders: string[];
    defaultTemperature: number;
    maxTokensLimit: number;
    disabledProviders: string[];
    disabledModels: string[];
  };
  providers: ProviderRow[];
  usage: {
    byModel?: ModelUsageRow[];
    totals?: { requests: number; totalTokens: number; costUsd: number };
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
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [primaryProvider, setPrimaryProvider] = useState("gemini");
  const [defaultTemperature, setDefaultTemperature] = useState(0.3);
  const [maxTokensLimit, setMaxTokensLimit] = useState(8192);
  const [disabledProviders, setDisabledProviders] = useState<string[]>([]);

  const loadModels = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/models", {
        credentials: "include",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: AdminModelsPayload;
        error?: string;
      } | null;
      if (!res.ok || !json?.success || !json.data) {
        throw new Error(json?.error || `Failed to load provider health (${res.status})`);
      }
      setData(json.data);
      if (json.data.config) {
        setPrimaryProvider(json.data.config.primaryProvider);
        setDefaultTemperature(json.data.config.defaultTemperature);
        setMaxTokensLimit(json.data.config.maxTokensLimit);
        setDisabledProviders(json.data.config.disabledProviders ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch model registry.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadModels();
  }, [loadModels]);

  const saveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/models", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          primaryProvider,
          defaultTemperature,
          maxTokensLimit,
          disabledProviders,
        }),
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }
      setNotice("AI provider routing configuration saved to PostgreSQL.");
      await loadModels();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save provider config");
    } finally {
      setSaving(false);
    }
  };

  const providers = data?.providers ?? [];
  const allModels = providers.flatMap((p) =>
    p.models.map((m) => ({ ...m, providerAvailable: p.available })),
  );
  const byModel = data?.usage.byModel ?? [];

  return (
    <ModuleLayout
      title="AI Providers & Model Registry"
      subtitle="Configure routing priority & guardrails, inspect provider readiness, and track persisted usage. API keys never leave the server."
      subnav={ADMIN_SUBNAV}
      actions={
        <button
          type="button"
          onClick={() => void loadModels()}
          disabled={loading}
          className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh Health
        </button>
      }
    >
      <div className="space-y-6">
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-200">
            {notice}
          </div>
        )}

        {loading && !data ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-36 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/50" />
            ))}
          </div>
        ) : (
          data && (
            <>
              {/* Routing Config Form */}
              <form
                onSubmit={saveConfig}
                className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-white">Provider Routing & Policy Overrides</h2>
                    <p className="text-[11px] text-slate-400">
                      Persisted platform routing defaults (credentials remain server-side in environment variables).
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" /> {saving ? "Saving..." : "Save Config"}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-slate-400">Primary Provider</span>
                    <select
                      value={primaryProvider}
                      onChange={(e) => setPrimaryProvider(e.target.value)}
                      className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-white"
                    >
                      {["gemini", "openai", "anthropic", "deepseek", "grok", "ollama"].map((p) => (
                        <option key={p} value={p}>
                          {p.toUpperCase()}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Default Temperature (0 - 2)</span>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="2"
                      value={defaultTemperature}
                      onChange={(e) => setDefaultTemperature(parseFloat(e.target.value) || 0.3)}
                      className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-white font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Max Tokens Ceiling</span>
                    <input
                      type="number"
                      min="128"
                      max="128000"
                      step="256"
                      value={maxTokensLimit}
                      onChange={(e) => setMaxTokensLimit(parseInt(e.target.value, 10) || 8192)}
                      className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-white font-mono"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="text-slate-400">Enabled Providers:</span>
                  {providers.map((p) => {
                    const isDisabled = disabledProviders.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setDisabledProviders((prev) =>
                            isDisabled ? prev.filter((x) => x !== p.id) : [...prev, p.id],
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg border font-mono ${
                          !isDisabled
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                            : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                        }`}
                      >
                        {p.id}: {!isDisabled ? "ENABLED" : "ADMIN DISABLED"}
                      </button>
                    );
                  })}
                </div>
              </form>

              {/* Provider Status Cards */}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {providers.map((provider) => (
                  <article
                    key={provider.id}
                    className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold text-white">{provider.name}</h3>
                          <p className="text-[11px] text-slate-400">
                            Env Key: <code>{provider.envKey}</code>
                          </p>
                        </div>
                        <StatusBadge status={provider.status} />
                      </div>
                      <p className="mt-3 rounded-xl border border-white/5 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
                        {provider.credentialStatus}
                      </p>
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-400 border-t border-white/5 pt-2.5">
                      <span>{provider.models.length} model(s)</span>
                      <span>
                        {provider.latencyMs !== null ? `${provider.latencyMs}ms probe` : "Server env"}
                      </span>
                    </div>
                  </article>
                ))}
              </div>

              {/* Model Usage & Catalog */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 space-y-3">
                <h2 className="text-sm font-bold text-white">
                  Registered Models ({allModels.length}) & Persisted Usage ({data.usage.totals?.requests ?? 0} calls)
                </h2>
                {byModel.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {byModel.map((row) => (
                      <div key={`${row.provider}-${row.model}`} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs">
                        <div className="flex justify-between font-bold text-white">
                          <span>{row.model}</span>
                          <span className="text-emerald-400 font-mono">${row.costUsd.toFixed(4)}</span>
                        </div>
                        <p className="text-[11px] text-slate-400 font-mono mt-1">
                          {row.provider.toUpperCase()} · {row.requests} req · {row.totalTokens.toLocaleString()} tok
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
