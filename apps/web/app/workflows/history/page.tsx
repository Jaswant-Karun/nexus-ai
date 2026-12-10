'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  listAwseExecutions,
  type AwseExecutionSummary,
} from '@/services/orchestration.service';
import { AlertCircle, ArrowUpRight, Clock, GitFork, RefreshCw, Search } from 'lucide-react';

const workflowsSubnav = [
  { label: 'Workflows Hub', href: '/workflows' },
  { label: 'AWSE Synthesis', href: '/problem-understanding' },
  { label: 'New Workflow', href: '/workflows/create' },
  { label: 'DAG Editor', href: '/workflows/editor' },
  { label: 'Live Execution', href: '/workflows/execution' },
  { label: 'Run History', href: '/workflows/history' },
];

export default function WorkflowHistoryPage() {
  const [runs, setRuns] = useState<AwseExecutionSummary[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRuns = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRuns(await listAwseExecutions(50));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to fetch AWSE execution history');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return runs;
    return runs.filter(
      (r) =>
        r.problem.toLowerCase().includes(q) ||
        r.domain.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q) ||
        r.execution_id.toLowerCase().includes(q),
    );
  }, [runs, search]);

  return (
    <ModuleLayout
      title="AWSE Workflow Execution History"
      subtitle="Persisted execution ledger with confidence scores, node completion ratios, and reports"
      subnav={workflowsSubnav}
      actions={
        <button
          type="button"
          onClick={() => void loadRuns()}
          className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      }
    >
      <div className="space-y-5">
        <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter history by problem, domain, status, or ID..."
              className="w-full pl-9 pr-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white placeholder-slate-500 focus:border-indigo-500 outline-none"
            />
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              {error}
            </span>
            <button type="button" onClick={() => void loadRuns()} className="px-3 py-1 rounded-lg bg-rose-500/20 font-semibold">
              Retry
            </button>
          </div>
        )}

        {loading && runs.length === 0 ? (
          <div className="h-48 rounded-2xl bg-slate-900/50 border border-slate-800 animate-pulse" />
        ) : filtered.length === 0 ? (
          <div className="p-10 rounded-2xl bg-slate-900/50 border border-slate-800 text-center space-y-2">
            <GitFork className="w-8 h-8 text-slate-500 mx-auto" />
            <div className="text-sm font-semibold text-white">No persisted workflow runs found</div>
            <p className="text-xs text-slate-400">Run a problem through AWSE Synthesis to record execution history.</p>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto rounded-2xl bg-slate-900/60 border border-slate-800">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-4">Execution ID</th>
                    <th className="py-3 px-4">Problem</th>
                    <th className="py-3 px-4">Domain</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Nodes</th>
                    <th className="py-3 px-4">Confidence</th>
                    <th className="py-3 px-4 text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filtered.map((r) => (
                    <tr key={r.execution_id} className="hover:bg-slate-800/30">
                      <td className="py-3 px-4 font-mono text-indigo-300 whitespace-nowrap">{r.execution_id}</td>
                      <td className="py-3 px-4 text-white max-w-md truncate">{r.problem}</td>
                      <td className="py-3 px-4 text-slate-300">{r.domain}</td>
                      <td className="py-3 px-4 font-semibold text-slate-200">{r.status}</td>
                      <td className="py-3 px-4 font-mono text-slate-300">{r.completed_nodes}/{r.total_nodes}</td>
                      <td className="py-3 px-4 font-semibold text-emerald-400">{r.confidence}%</td>
                      <td className="py-3 px-4 text-right">
                        <Link
                          href={`/workflows/execution?id=${encodeURIComponent(r.execution_id)}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-indigo-600 text-slate-200 hover:text-white font-semibold"
                        >
                          Open <ArrowUpRight className="w-3 h-3" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden space-y-3">
              {filtered.map((r) => (
                <Link
                  key={`m-${r.execution_id}`}
                  href={`/workflows/execution?id=${encodeURIComponent(r.execution_id)}`}
                  className="block p-4 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-indigo-300">{r.execution_id}</span>
                    <span className="text-[11px] font-semibold text-emerald-400">{r.confidence}% • {r.status}</span>
                  </div>
                  <p className="text-xs text-white line-clamp-2">{r.problem}</p>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>{r.domain} ({r.completed_nodes}/{r.total_nodes} nodes)</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" /> {r.start_time.slice(0, 10)}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </>
        )}
      </div>
    </ModuleLayout>
  );
}
