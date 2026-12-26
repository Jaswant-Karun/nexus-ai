"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { authFetch } from "@/lib/auth-fetch";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  Brain,
  CheckCircle2,
  Cpu,
  Database,
  GitBranch,
  HardDrive,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import { intelligenceSubnav } from "./_subnav";

interface SpecializedModelInfo {
  id?: string;
  name?: string;
  task?: string;
  version?: string;
  loaded?: boolean;
  installed?: boolean;
  available?: boolean;
  algorithm?: string;
  size_kb?: number;
  inference_latency_ms?: number;
  metrics?: Record<string, number | string>;
  onnx_exported?: boolean;
}

interface ModelsHealthPayload {
  status?: string;
  error_code?: string | null;
  message?: string | null;
  local_engine?: {
    installed?: boolean;
    model_loaded?: boolean;
    active_model?: string | null;
    backend?: string | null;
    error_code?: string | null;
  };
}

interface SpecializedPayload {
  trained_at?: string;
  onnx_conversion_status?: string;
  models?: SpecializedModelInfo[];
}

interface AgentsHealthPayload {
  status?: string;
  registered_count?: number;
  enabled_count?: number;
  dead_letters_count?: number;
}

interface AwseHealthPayload {
  status?: string;
  registered_agents?: number;
  active_workflows?: number;
}

interface KnowledgeHealthPayload {
  status?: string;
  qdrant_connected?: boolean;
  embedding_available?: boolean;
  embedding_error_code?: string | null;
  lexical_fallback_active?: boolean;
  indexed_documents?: number;
}

interface MemoryHealthPayload {
  status?: string;
  total_memories?: number;
  total_entities?: number;
  total_relationships?: number;
}

interface DependencyPayload {
  offline_core_ready?: boolean;
  external_ai_apis?: string;
  external_ai_required?: boolean;
  local_capabilities?: Record<string, boolean | number | string>;
  optional_external_integrations?: Record<string, boolean | string>;
}

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await authFetch(url, { credentials: "include", cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export default function LocalIntelligenceCenterPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modelsHealth, setModelsHealth] = useState<ModelsHealthPayload | null>(null);
  const [specialized, setSpecialized] = useState<SpecializedPayload | null>(null);
  const [agentsHealth, setAgentsHealth] = useState<AgentsHealthPayload | null>(null);
  const [awseHealth, setAwseHealth] = useState<AwseHealthPayload | null>(null);
  const [knowledgeHealth, setKnowledgeHealth] = useState<KnowledgeHealthPayload | null>(null);
  const [memoryHealth, setMemoryHealth] = useState<MemoryHealthPayload | null>(null);
  const [deps, setDeps] = useState<DependencyPayload | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mh, sp, ah, aw, kh, mem, dp] = await Promise.all([
        fetchJson<ModelsHealthPayload>("/api/ai/api/v1/models/health?live=false"),
        fetchJson<SpecializedPayload>("/api/ai/api/v1/models/specialized"),
        fetchJson<AgentsHealthPayload>("/api/ai/api/v1/agents/health"),
        fetchJson<AwseHealthPayload>("/api/ai/api/v1/awse/health"),
        fetchJson<KnowledgeHealthPayload>("/api/ai/api/v1/knowledge/health"),
        fetchJson<MemoryHealthPayload>("/api/ai/api/v1/memory/health"),
        fetchJson<DependencyPayload>("/api/ai/api/v1/memory/dependencies"),
      ]);
      if (!mh && !sp && !ah && !aw && !kh && !mem) {
        setError("AI service is unreachable. Verify nexus-ai-service is running on port 8001.");
      }
      setModelsHealth(mh);
      setSpecialized(sp);
      setAgentsHealth(ah);
      setAwseHealth(aw);
      setKnowledgeHealth(kh);
      setMemoryHealth(mem);
      setDeps(dp);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Local Intelligence Center.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const specializedModels = specialized?.models ?? [];
  const localLlmLoaded = Boolean(modelsHealth?.local_engine?.model_loaded);
  const localLlmCode =
    modelsHealth?.local_engine?.error_code ?? modelsHealth?.error_code ?? "MODEL_NOT_INSTALLED";
  const embeddingAvailable = Boolean(knowledgeHealth?.embedding_available);

  const architectureSteps = [
    {
      title: "Problem Input",
      status: "Ready",
      ok: true,
      detail: "Web & Flutter task submission",
    },
    {
      title: "7 Specialized Models",
      status: specializedModels.length > 0 ? `${specializedModels.length} Trained` : "Unavailable",
      ok: specializedModels.length > 0,
      detail: "Intent, Domain, Complexity, Router, Critic, RAG, Safety",
    },
    {
      title: "AWSE Synthesizer",
      status: awseHealth?.status === "healthy" || awseHealth?.status === "ok" ? "Online" : "Check",
      ok: Boolean(awseHealth),
      detail: "Dynamic DAG planning & validation",
    },
    {
      title: "13-Agent Bus",
      status: agentsHealth ? `${agentsHealth.enabled_count ?? 0}/${agentsHealth.registered_count ?? 0} Active` : "Offline",
      ok: Boolean(agentsHealth),
      detail: "Internal typed message bus",
    },
    {
      title: "Local RAG & Memory",
      status: knowledgeHealth?.qdrant_connected ? "Qdrant + PG" : knowledgeHealth ? "Lexical + PG" : "Offline",
      ok: Boolean(knowledgeHealth || memoryHealth),
      detail: embeddingAvailable ? "Dense embeddings active" : "Lexical fallback active",
    },
    {
      title: "Local LLM Engine",
      status: localLlmLoaded ? "Loaded" : localLlmCode,
      ok: localLlmLoaded,
      detail: localLlmLoaded ? (modelsHealth?.local_engine?.active_model ?? "GGUF") : "Weights not installed",
    },
  ];

  return (
    <ModuleLayout
      title="Local Intelligence Center"
      subtitle="Self-contained NEXUS AI runtime: 7 trained task models, AWSE DAG engine, 13-agent bus, local RAG, memory, and zero external AI API dependency"
      subnav={intelligenceSubnav}
      actions={
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-dark-100 dark:hover:bg-white/[0.08]"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Refresh Status
        </button>
      }
    >
      <div className="space-y-6">
        {error && (
          <div className="flex items-start gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <div>
              <p className="font-semibold">Backend Connectivity Notice</p>
              <p className="text-xs text-rose-200/80">{error}</p>
            </div>
          </div>
        )}

        {/* Top KPI Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-dark-900/60">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-dark-400">
              <span>External AI APIs</span>
              <ShieldCheck className="h-4 w-4 text-emerald-500" />
            </div>
            <p className="mt-2 text-lg font-bold text-emerald-600 dark:text-emerald-400">
              {deps?.external_ai_apis === "removed" || deps?.external_ai_required === false
                ? "0 Required"
                : "Local-First"}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-dark-400">
              No Gemini, OpenAI, or Ollama key needed
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-dark-900/60">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-dark-400">
              <span>Task Models</span>
              <Sparkles className="h-4 w-4 text-brand-500" />
            </div>
            <p className="mt-2 text-lg font-bold text-slate-900 dark:text-white">
              {specializedModels.length} Trained
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-dark-400">
              ONNX: {specialized?.onnx_conversion_status ?? "ready"}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-dark-900/60">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-dark-400">
              <span>Local LLM (GGUF)</span>
              <Cpu className={`h-4 w-4 ${localLlmLoaded ? "text-emerald-500" : "text-amber-500"}`} />
            </div>
            <p className={`mt-2 text-sm font-bold ${localLlmLoaded ? "text-emerald-500" : "text-amber-500"}`}>
              {localLlmLoaded ? "Loaded" : localLlmCode}
            </p>
            <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-dark-400">
              {modelsHealth?.local_engine?.active_model ?? "CPU inference ready when weights added"}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-dark-900/60">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-dark-400">
              <span>Agent Registry</span>
              <Bot className="h-4 w-4 text-cyan-500" />
            </div>
            <p className="mt-2 text-lg font-bold text-slate-900 dark:text-white">
              {agentsHealth?.enabled_count ?? 0} / {agentsHealth?.registered_count ?? 0}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-dark-400">
              Dead letters: {agentsHealth?.dead_letters_count ?? 0}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-dark-900/60">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-dark-400">
              <span>Local RAG</span>
              <HardDrive className="h-4 w-4 text-indigo-500" />
            </div>
            <p className="mt-2 text-lg font-bold text-slate-900 dark:text-white">
              {knowledgeHealth?.indexed_documents ?? 0} Docs
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-dark-400">
              {embeddingAvailable ? "Dense Vector" : "Lexical Fallback"}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-dark-900/60">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-dark-400">
              <span>Memory & Graph</span>
              <Database className="h-4 w-4 text-violet-500" />
            </div>
            <p className="mt-2 text-lg font-bold text-slate-900 dark:text-white">
              {memoryHealth?.total_memories ?? 0} Mem
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-dark-400">
              {memoryHealth?.total_entities ?? 0} entities · {memoryHealth?.total_relationships ?? 0} edges
            </p>
          </div>
        </div>

        {/* Live Architecture Pipeline Visualization */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.08] dark:bg-dark-900/60">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Local Intelligence Architecture Pipeline
              </h2>
              <p className="text-xs text-slate-500 dark:text-dark-400">
                Live subsystem status across AWSE, trained task classifiers, internal agent bus, and local knowledge/memory
              </p>
            </div>
            <Link
              href="/problem-understanding"
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-500"
            >
              Launch AWSE Task <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            {architectureSteps.map((step) => (
              <div
                key={step.title}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/[0.07] dark:bg-white/[0.03]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      {step.title}
                    </span>
                    {step.ok ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    )}
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500 dark:text-dark-400">{step.detail}</p>
                </div>
                <span
                  className={`mt-3 inline-flex w-fit rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    step.ok
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                      : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                  }`}
                >
                  {step.status}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* 7 Specialized Intelligence Models */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.08] dark:bg-dark-900/60">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                7 Specialized Intelligence Models
              </h2>
              <p className="text-xs text-slate-500 dark:text-dark-400">
                CPU-trained scikit-learn / ONNX task models powering AWSE routing, RAG relevance, and safety checks
              </p>
            </div>
            {specialized?.trained_at && (
              <span className="text-[11px] text-slate-500 dark:text-dark-400">
                Trained: {new Date(specialized.trained_at).toLocaleString()}
              </span>
            )}
          </div>

          {loading && specializedModels.length === 0 ? (
            <div className="flex items-center gap-2 py-8 text-xs text-slate-500 dark:text-dark-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading specialized model registry...
            </div>
          ) : specializedModels.length === 0 ? (
            <p className="py-6 text-xs text-slate-500 dark:text-dark-400">
              No specialized model metadata returned by AI service.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {specializedModels.map((m) => {
                const displayName = m.name ?? m.id ?? "Specialized Model";
                const isReady = Boolean(m.loaded || m.installed || m.available);
                return (
                <div
                  key={m.id ?? displayName}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-white/[0.07] dark:bg-white/[0.02]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">{displayName}</h3>
                      <p className="truncate text-[11px] text-slate-500 dark:text-dark-400">
                        {m.task ?? m.algorithm ?? "Specialized Task Model"}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        isReady
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                          : "bg-slate-500/15 text-slate-600 dark:text-dark-300"
                      }`}
                    >
                      {m.loaded ? "Loaded" : isReady ? "Ready" : "Registered"}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-slate-600 dark:text-dark-300">
                    {m.version && <span className="rounded bg-white px-2 py-0.5 dark:bg-white/[0.06]">{m.version}</span>}
                    {typeof m.size_kb === "number" && (
                      <span className="rounded bg-white px-2 py-0.5 dark:bg-white/[0.06]">
                        {m.size_kb.toFixed(0)} KB
                      </span>
                    )}
                    {typeof m.inference_latency_ms === "number" && (
                      <span className="rounded bg-white px-2 py-0.5 dark:bg-white/[0.06]">
                        {m.inference_latency_ms.toFixed(1)} ms
                      </span>
                    )}
                    {m.metrics &&
                      Object.entries(m.metrics)
                        .slice(0, 2)
                        .map(([k, v]) => (
                          <span key={k} className="rounded bg-white px-2 py-0.5 dark:bg-white/[0.06]">
                            {k}: {typeof v === "number" ? v.toFixed(3) : String(v)}
                          </span>
                        ))}
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Quick Navigation Grid */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Link
            href="/problem-understanding"
            className="group rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-brand-500/50 dark:border-white/[0.08] dark:bg-dark-900/60"
          >
            <GitBranch className="h-5 w-5 text-brand-500" />
            <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">AWSE Task Workspace</h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-dark-400">
              Analyze tasks, synthesize DAGs, run agents, and inspect explainability.
            </p>
          </Link>

          <Link
            href="/intelligence-center/communication"
            className="group rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-brand-500/50 dark:border-white/[0.08] dark:bg-dark-900/60"
          >
            <Activity className="h-5 w-5 text-cyan-500" />
            <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">Agent Bus & Traces</h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-dark-400">
              Inspect 13 registered agents, inter-agent messages, and execution traces.
            </p>
          </Link>

          <Link
            href="/knowledge"
            className="group rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-brand-500/50 dark:border-white/[0.08] dark:bg-dark-900/60"
          >
            <Brain className="h-5 w-5 text-indigo-500" />
            <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">Local Knowledge & RAG</h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-dark-400">
              Upload documents, search chunks, and view grounded citations.
            </p>
          </Link>

          <Link
            href="/intelligence-center/dependencies"
            className="group rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-brand-500/50 dark:border-white/[0.08] dark:bg-dark-900/60"
          >
            <ShieldCheck className="h-5 w-5 text-emerald-500" />
            <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">API Dependency Status</h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-dark-400">
              Verify offline readiness, missing weights, and zero-key guarantees.
            </p>
          </Link>
        </div>
      </div>
    </ModuleLayout>
  );
}
