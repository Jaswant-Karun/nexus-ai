"use client";

import { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { ADMIN_SUBNAV } from "@/lib/admin-ui";
import { RefreshCw, Search } from "lucide-react";

interface SearchIndexStats {
  knowledgeDocs: number;
  indexedDocs: number;
  totalChunks: number;
  ragQueryCount: number;
  qdrantStatus: string;
  qdrantLatencyMs: number | null;
}

export default function AdminSearchPage() {
  const [stats, setStats] = useState<SearchIndexStats | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/system", { cache: "no-store" });
      const json = (await res.json()) as { success?: boolean; data?: { searchIndex: SearchIndexStats } };
      if (json.success && json.data?.searchIndex) setStats(json.data.searchIndex);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ModuleLayout
      title="Search & Vector Index Administration"
      subtitle="Live PostgreSQL KnowledgeChunk & Qdrant collection telemetry"
      subnav={ADMIN_SUBNAV}
      actions={
        <button
          type="button"
          onClick={() => void load()}
          className="px-3.5 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh Index Stats
        </button>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Search className="w-3.5 h-3.5 text-cyan-400" /> Qdrant Vector Store
          </div>
          <div className="text-xl font-bold text-white mt-1 uppercase">
            {stats ? stats.qdrantStatus : "Checking…"}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            Probe latency: {stats?.qdrantLatencyMs == null ? "Unavailable" : `${stats.qdrantLatencyMs}ms`}
          </div>
        </div>
        <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="text-xs text-slate-400">Indexed Documents & Chunks</div>
          <div className="text-xl font-bold text-white font-mono mt-1">
            {stats ? `${stats.indexedDocs} / ${stats.knowledgeDocs} docs` : "—"}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            {stats ? `${stats.totalChunks} chunks in PostgreSQL` : ""}
          </div>
        </div>
        <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="text-xs text-slate-400">Total RAG Queries</div>
          <div className="text-xl font-bold text-white font-mono mt-1">
            {stats ? stats.ragQueryCount : "—"}
          </div>
          <div className="text-xs text-slate-400 mt-1">Persisted in RagQueryLog</div>
        </div>
      </div>
    </ModuleLayout>
  );
}
