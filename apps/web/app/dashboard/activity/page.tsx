'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { authFetch } from '@/lib/auth-fetch';
import { RefreshCw, Search, AlertCircle, CheckCircle2, AlertTriangle } from 'lucide-react';

const dashboardSubnav = [
  { label: 'Overview', href: '/dashboard/overview' },
  { label: 'Home View', href: '/dashboard/home' },
  { label: 'Live Activity', href: '/dashboard/activity' },
  { label: 'Favorites', href: '/dashboard/favorites' },
  { label: 'Recent Runs', href: '/dashboard/recent' },
];

interface ActivityItem {
  id: string;
  type: 'workflow' | 'agent';
  event: string;
  detail: string;
  timestamp: string;
  status: string;
}

export default function DashboardActivityPage() {
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [filterType, setFilterType] = useState<'all' | 'workflow' | 'agent'>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadActivity = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [wfRes, agRes] = await Promise.all([
        authFetch('/api/workflows/executions?limit=25').catch(() => null),
        authFetch('/api/agents/executions?limit=25').catch(() => null),
      ]);

      const combined: ActivityItem[] = [];

      if (wfRes && wfRes.ok) {
        const wfJson = (await wfRes.json().catch(() => ({}))) as {
          data?: Array<{ id: string; workflowName?: string; status: string; startedAt?: string; createdAt?: string }>;
        };
        for (const e of wfJson.data ?? []) {
          combined.push({
            id: `wf-${e.id}`,
            type: 'workflow',
            event: `Workflow: ${e.workflowName ?? e.id}`,
            detail: `Execution status: ${e.status}`,
            timestamp: e.startedAt ?? e.createdAt ?? new Date().toISOString(),
            status: e.status.toLowerCase(),
          });
        }
      }

      if (agRes && agRes.ok) {
        const agJson = (await agRes.json().catch(() => ({}))) as {
          executions?: Array<{ id?: string; agent_type?: string; status?: string; timestamp?: string }>;
          data?: Array<{ id?: string; agent_type?: string; status?: string; timestamp?: string }>;
        };
        for (const a of agJson.executions ?? agJson.data ?? []) {
          combined.push({
            id: `ag-${a.id ?? Math.random()}`,
            type: 'agent',
            event: `Agent Run: ${a.agent_type ?? 'specialist'}`,
            detail: `Status: ${a.status ?? 'completed'}`,
            timestamp: a.timestamp ?? new Date().toISOString(),
            status: (a.status ?? 'completed').toLowerCase(),
          });
        }
      }

      if ((!wfRes || !wfRes.ok) && (!agRes || !agRes.ok)) {
        throw new Error('Unable to load workflow or agent execution logs.');
      }

      combined.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      setItems(combined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load live activity');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadActivity();
  }, [loadActivity]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((a) => {
      const matchesType = filterType === 'all' || a.type === filterType;
      const matchesSearch = !q || a.event.toLowerCase().includes(q) || a.detail.toLowerCase().includes(q);
      return matchesType && matchesSearch;
    });
  }, [items, filterType, search]);

  return (
    <ModuleLayout
      title="Platform Activity & Audit Stream"
      subtitle="Live workflow and agent execution feed backed by PostgreSQL and AI service logs"
      subnav={dashboardSubnav}
      actions={
        <button
          type="button"
          onClick={() => void loadActivity()}
          className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search activity…"
              className="w-full pl-9 pr-3 py-2 bg-slate-900/70 border border-slate-800 rounded-xl text-xs text-white"
            />
          </div>
          <div className="flex gap-1.5">
            {(['all', 'workflow', 'agent'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFilterType(t)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize ${
                  filterType === t ? 'bg-indigo-600 text-white' : 'bg-slate-900 text-slate-400 border border-slate-800'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </span>
            <button
              type="button"
              onClick={() => void loadActivity()}
              className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-xs text-slate-400">
            Loading live execution activity…
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-xs text-slate-400">
            No execution activity recorded yet. Run a workflow or agent to see live events here.
          </div>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((a) => (
              <div
                key={a.id}
                className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 flex items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3 min-w-0">
                  {a.status === 'failed' ? (
                    <AlertTriangle className="w-4 h-4 text-rose-400 mt-0.5 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{a.event}</p>
                    <p className="text-xs text-slate-400">{a.detail}</p>
                  </div>
                </div>
                <span className="text-xs text-slate-500 shrink-0">
                  {new Date(a.timestamp).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
