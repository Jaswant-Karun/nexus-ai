'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { authFetch } from '@/lib/auth-fetch';
import { Brain, Search, Trash2, RefreshCw, AlertCircle } from 'lucide-react';

const agentsSubnav = [
  { label: 'Agent Fleet', href: '/agents' },
  { label: 'Create Agent', href: '/agents/create' },
  { label: 'Marketplace', href: '/agents/marketplace' },
  { label: 'Agent Memory', href: '/agents/memory' },
  { label: 'Performance', href: '/agents/performance' },
  { label: 'Audit Logs', href: '/agents/logs' },
  { label: 'Fleet Settings', href: '/agents/settings' },
];

interface MemoryRecord {
  id: string;
  scope: string;
  title: string;
  content: string;
  importance: number;
  updatedAt: string;
  source?: string;
}

export default function AgentMemoryPage() {
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadMemories = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/memory?limit=50');
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: MemoryRecord[];
        error?: string;
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to load memories (${res.status})`);
      }
      setMemories(json.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load memories');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMemories();
  }, [loadMemories]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return memories;
    return memories.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q) ||
        m.scope.toLowerCase().includes(q)
    );
  }, [memories, search]);

  const handleDelete = async (id: string) => {
    if (deletingId) return;
    setDeletingId(id);
    setError(null);
    try {
      const res = await authFetch(`/api/memory?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to delete memory (${res.status})`);
      }
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete memory');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <ModuleLayout
      title="Agent Cognitive & Semantic Memory"
      subtitle="Inspect and curate persistent PostgreSQL + Qdrant memory records across agent runs"
      subnav={agentsSubnav}
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadMemories()}
            className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 transition-all flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <Link
            href="/knowledge-graph"
            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-all shadow-md shadow-indigo-600/30 flex items-center gap-1.5"
          >
            <Brain className="w-3.5 h-3.5" /> Knowledge Graph View
          </Link>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter stored memories…"
            className="w-full pl-9 pr-3 py-2 bg-slate-900/70 border border-slate-800 rounded-xl text-xs text-white focus:border-indigo-500 outline-none"
          />
        </div>

        {error && (
          <div className="p-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </span>
            <button
              type="button"
              onClick={() => void loadMemories()}
              className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-xs text-slate-400">
            Loading agent memories…
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-xs text-slate-400">
            No persistent memory records found. Run chats, workflows, or add memories in the Memory Console.
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map((m) => (
              <div
                key={m.id}
                className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                      {m.scope}
                    </span>
                    <h4 className="text-sm font-bold text-white">{m.title}</h4>
                  </div>
                  <p className="text-xs text-slate-300 whitespace-pre-wrap">{m.content}</p>
                  <p className="text-[11px] text-slate-500">
                    Importance: {(m.importance * 100).toFixed(0)}% • Updated {new Date(m.updatedAt).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={deletingId === m.id}
                  onClick={() => void handleDelete(m.id)}
                  className="p-2 rounded-xl text-slate-500 hover:text-rose-400 hover:bg-slate-800 disabled:opacity-50 self-end sm:self-start"
                  title="Delete Memory"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
