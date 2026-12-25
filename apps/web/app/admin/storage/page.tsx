"use client";

import { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { ADMIN_SUBNAV } from "@/lib/admin-ui";
import { Database, Play, RefreshCw } from "lucide-react";

interface StoragePayload {
  storage: { files: number; sizeBytes: number; sizeGb: number };
  searchIndex: { knowledgeDocs: number; indexedDocs: number; totalChunks: number; qdrantStatus: string };
  jobs: { completed: number; pending: number; processing: number; failed: number };
}

export default function AdminStoragePage() {
  const [data, setData] = useState<StoragePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/system", { cache: "no-store" });
      const json = (await res.json()) as { success?: boolean; data?: StoragePayload; error?: string };
      if (!res.ok || !json.success || !json.data) throw new Error(json.error ?? `HTTP ${res.status}`);
      setData(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load storage metrics");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const processJobs = async () => {
    setNotice("");
    setError("");
    const res = await fetch("/api/admin/system", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "process_jobs" }),
    });
    const json = (await res.json()) as { success?: boolean; data?: unknown; error?: string };
    if (res.ok && json.success) {
      setNotice(`Job worker run complete: ${JSON.stringify(json.data)}`);
      await load();
    } else {
      setError(json.error ?? "Failed to run AI job worker");
    }
  };

  return (
    <ModuleLayout
      title="Cluster Storage & Job Queues"
      subtitle="Live PostgreSQL storage utilization, RAG chunk index counts & AI processing queue"
      subnav={ADMIN_SUBNAV}
      actions={
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void processJobs()}
            className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold flex items-center gap-1"
          >
            <Play className="w-3.5 h-3.5" /> Run AI Job Queue
          </button>
          <button
            type="button"
            onClick={() => void load()}
            className="px-3 py-1.5 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {error && <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">{error}</div>}
        {notice && <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-3 text-xs text-emerald-200">{notice}</div>}
        {data && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Database className="w-4 h-4 text-emerald-400" /> Workspace Files
              </div>
              <div className="text-2xl font-bold text-white font-mono mt-1">{data.storage.files} files</div>
              <div className="text-xs text-slate-400 mt-1">{data.storage.sizeGb} GB verified</div>
            </div>
            <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
              <div className="text-xs text-slate-400">Vector & Chunk Index</div>
              <div className="text-2xl font-bold text-white font-mono mt-1">{data.searchIndex.totalChunks} chunks</div>
              <div className="text-xs text-slate-400 mt-1">
                {data.searchIndex.indexedDocs}/{data.searchIndex.knowledgeDocs} docs · Qdrant {data.searchIndex.qdrantStatus}
              </div>
            </div>
            <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
              <div className="text-xs text-slate-400">AI Processing Queue</div>
              <div className="text-2xl font-bold text-white font-mono mt-1">{data.jobs.completed} done</div>
              <div className="text-xs text-slate-400 mt-1">
                {data.jobs.pending} pending · {data.jobs.processing} active · {data.jobs.failed} failed
              </div>
            </div>
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
