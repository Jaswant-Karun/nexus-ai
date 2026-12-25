"use client";

import { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { ADMIN_SUBNAV } from "@/lib/admin-ui";
import { Play, RefreshCw, Server } from "lucide-react";

interface SystemHealthPayload {
  services: Array<{
    id: string;
    name: string;
    target: string;
    status: "healthy" | "degraded" | "unavailable";
    latencyMs: number | null;
    detail: string;
  }>;
  storage: { files: number; sizeBytes: number; sizeGb: number };
  searchIndex: {
    knowledgeDocs: number;
    indexedDocs: number;
    totalChunks: number;
    ragQueryCount: number;
    qdrantStatus: string;
    qdrantLatencyMs: number | null;
  };
  jobs: { completed: number; pending: number; processing: number; failed: number };
  runtime: { nodeVersion: string; uptimeSec: number; envMode: string };
}

export default function AdminSystemPage() {
  const [data, setData] = useState<SystemHealthPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/system", { cache: "no-store" });
      const json = (await res.json()) as { success?: boolean; data?: SystemHealthPayload; error?: string };
      if (!res.ok || !json.success || !json.data) throw new Error(json.error ?? `HTTP ${res.status}`);
      setData(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to probe system health");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runMaintenance = async (action: "process_jobs" | "expire_memories" | "run_due_schedules") => {
    setBusyAction(action);
    setNotice("");
    setError("");
    try {
      const res = await fetch("/api/admin/system", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json()) as { success?: boolean; data?: unknown; error?: string };
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      setNotice(`${action} completed: ${JSON.stringify(json.data)}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Maintenance action failed");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <ModuleLayout
      title="System Health & Background Queues"
      subtitle="Live service readiness probes across PostgreSQL, FastAPI, Qdrant, Ollama, and n8n"
      subnav={ADMIN_SUBNAV}
      actions={
        <button
          type="button"
          onClick={() => void load()}
          className="px-3.5 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Probe Services
        </button>
      }
    >
      <div className="space-y-5">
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

        {data && (
          <>
            <div className="space-y-3">
              {data.services.map((s) => (
                <div
                  key={s.id}
                  className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Server className="w-4 h-4 text-indigo-400" />
                      <h4 className="text-sm font-bold text-white">{s.name}</h4>
                    </div>
                    <p className="text-xs text-slate-400 font-mono mt-1">
                      {s.detail} · Latency: {s.latencyMs === null ? "Unavailable" : `${s.latencyMs}ms`}
                    </p>
                  </div>
                  <span
                    className={`self-start sm:self-center text-xs font-semibold px-3 py-1 rounded-full border ${
                      s.status === "healthy"
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                        : s.status === "degraded"
                          ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                          : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                    }`}
                  >
                    {s.status.toUpperCase()}
                  </span>
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-white">Operational Maintenance Actions</h3>
                <span className="text-xs font-mono text-slate-400">
                  Node {data.runtime.nodeVersion} · Uptime {data.runtime.uptimeSec}s
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void runMaintenance("process_jobs")}
                  className="py-2.5 px-3 rounded-xl bg-indigo-600/20 border border-indigo-500/30 text-indigo-200 font-semibold flex items-center justify-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" /> Process Pending AI Jobs ({data.jobs.pending})
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void runMaintenance("expire_memories")}
                  className="py-2.5 px-3 rounded-xl bg-amber-600/20 border border-amber-500/30 text-amber-200 font-semibold flex items-center justify-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" /> Purge Expired Memories
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void runMaintenance("run_due_schedules")}
                  className="py-2.5 px-3 rounded-xl bg-emerald-600/20 border border-emerald-500/30 text-emerald-200 font-semibold flex items-center justify-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" /> Run Due Workflow Schedules
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </ModuleLayout>
  );
}
