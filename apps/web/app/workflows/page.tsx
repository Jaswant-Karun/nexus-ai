'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  listAwseExecutions,
  type AwseExecutionSummary,
} from '@/services/orchestration.service';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  GitFork,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Workflow,
} from 'lucide-react';

const workflowsSubnav = [
  { label: 'Workflows Hub', href: '/workflows' },
  { label: 'AWSE Synthesis', href: '/problem-understanding' },
  { label: 'New Workflow', href: '/workflows/create' },
  { label: 'DAG Editor', href: '/workflows/editor' },
  { label: 'Templates', href: '/workflows/templates' },
  { label: 'Live Execution', href: '/workflows/execution' },
  { label: 'Run History', href: '/workflows/history' },
];

interface SavedWorkflowRecord {
  id: string;
  name: string;
  description: string;
  status: string;
  nodes: unknown[];
  edges: unknown[];
  updatedAt: string;
}

export default function WorkflowsPage() {
  const [awseRuns, setAwseRuns] = useState<AwseExecutionSummary[]>([]);
  const [savedWorkflows, setSavedWorkflows] = useState<SavedWorkflowRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [execRes, wfRes] = await Promise.allSettled([
        listAwseExecutions(20),
        fetch('/api/workflows', { cache: 'no-store' }),
      ]);

      let loadedAny = false;
      if (execRes.status === 'fulfilled') {
        setAwseRuns(execRes.value);
        loadedAny = true;
      }
      if (wfRes.status === 'fulfilled' && wfRes.value.ok) {
        const body = await wfRes.value.json().catch(() => ({}));
        setSavedWorkflows(Array.isArray(body?.data) ? body.data : []);
        loadedAny = true;
      }
      if (!loadedAny) {
        setError('Unable to reach AWSE or Workspace Workflow API.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load workflows');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredRuns = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return awseRuns;
    return awseRuns.filter(
      (r) =>
        r.problem.toLowerCase().includes(q) ||
        r.domain.toLowerCase().includes(q) ||
        r.execution_id.toLowerCase().includes(q),
    );
  }, [awseRuns, search]);

  const completedCount = awseRuns.filter((r) => r.status === 'completed').length;

  return (
    <ModuleLayout
      title="Adaptive Workflow Engine & Pipelines"
      subtitle="Live AWSE multi-agent DAG executions paired with saved workspace workflow graphs"
      subnav={workflowsSubnav}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <Link
            href="/problem-understanding"
            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" /> New AWSE Synthesis
          </Link>
        </div>
      }
    >
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="text-xs text-slate-400">AWSE Persisted Runs</div>
            <div className="text-2xl font-bold text-white mt-1">{awseRuns.length}</div>
            <div className="text-xs text-emerald-400 mt-1 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> {completedCount} completed cleanly
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="text-xs text-slate-400">Saved Workspace DAGs</div>
            <div className="text-2xl font-bold text-white mt-1">{savedWorkflows.length}</div>
            <div className="text-xs text-indigo-400 mt-1">PostgreSQL persisted</div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="text-xs text-slate-400">Live Engine Mode</div>
            <div className="text-2xl font-bold text-white mt-1">DAG + Recovery</div>
            <div className="text-xs text-slate-400 mt-1">Parallel &amp; sequential stages</div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="relative w-full sm:max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search AWSE executions by problem, domain, or ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white placeholder-slate-500 focus:border-indigo-500 outline-none"
            />
          </div>
          <Link
            href="/workflows/create"
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 self-start sm:self-center"
          >
            <Plus className="w-3.5 h-3.5" /> Create Manual Workflow
          </Link>
        </div>

        {error && (
          <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              {error}
            </span>
            <button type="button" onClick={() => void loadData()} className="px-3 py-1 rounded-lg bg-rose-500/20 font-semibold">
              Retry
            </button>
          </div>
        )}

        <div className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Synthesized AWSE Executions ({filteredRuns.length})
          </h2>
          {loading && filteredRuns.length === 0 ? (
            <div className="h-44 rounded-2xl bg-slate-900/50 border border-slate-800 animate-pulse" />
          ) : filteredRuns.length === 0 ? (
            <div className="p-8 rounded-2xl bg-slate-900/50 border border-slate-800 text-center space-y-2">
              <Workflow className="w-8 h-8 text-slate-500 mx-auto" />
              <div className="text-sm font-semibold text-white">No AWSE executions yet</div>
              <p className="text-xs text-slate-400">
                Launch AWSE Synthesis to generate and run an adaptive multi-agent workflow DAG.
              </p>
              <Link
                href="/problem-understanding"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold mt-2"
              >
                Open AWSE Cockpit <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredRuns.map((run) => (
                <div
                  key={run.execution_id}
                  className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3 flex flex-col justify-between"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-indigo-300">{run.execution_id}</span>
                      <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-200 border border-slate-700">
                        {run.status} • {run.confidence}%
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-white line-clamp-2">{run.problem}</p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                      <span>Domain: {run.domain}</span>
                      <span>• {run.complexity}</span>
                      <span>• {run.completed_nodes}/{run.total_nodes} nodes</span>
                    </div>
                  </div>
                  <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500 flex items-center gap-1">
                      <Clock className="w-3 h-3" /> {run.start_time.slice(0, 16).replace('T', ' ')}
                    </span>
                    <Link
                      href={`/workflows/execution?id=${encodeURIComponent(run.execution_id)}`}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1"
                    >
                      <GitFork className="w-3 h-3" /> Inspect Run
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {savedWorkflows.length > 0 && (
          <div className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Saved Workspace Workflows ({savedWorkflows.length})
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {savedWorkflows.map((wf) => (
                <div key={wf.id} className="p-4 rounded-2xl bg-slate-900/50 border border-slate-800 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">{wf.name}</div>
                    <div className="text-xs text-slate-400 truncate">{wf.description || 'Custom DAG definition'}</div>
                  </div>
                  <Link
                    href={`/workflows/${wf.id}`}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold shrink-0"
                  >
                    Open
                  </Link>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
