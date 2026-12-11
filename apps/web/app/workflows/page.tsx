'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  listAwseExecutions,
  type AwseExecutionSummary,
} from '@/services/orchestration.service';
import {
  deleteWorkflow,
  executeWorkflow,
  listWorkflows,
  type SavedWorkflow,
} from '@/services/workflow.service';
import {
  AlertCircle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Clock,
  GitFork,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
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
  { label: 'Scheduler', href: '/workflows/scheduler' },
  { label: 'Analytics', href: '/workflows/analytics' },
];

export default function WorkflowsPage() {
  const router = useRouter();
  const [awseRuns, setAwseRuns] = useState<AwseExecutionSummary[]>([]);
  const [savedWorkflows, setSavedWorkflows] = useState<SavedWorkflow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [execRes, wfRes] = await Promise.allSettled([
        listAwseExecutions(12),
        listWorkflows(),
      ]);

      let loadedAny = false;
      if (execRes.status === 'fulfilled') {
        setAwseRuns(execRes.value);
        loadedAny = true;
      }
      if (wfRes.status === 'fulfilled') {
        setSavedWorkflows(wfRes.value);
        loadedAny = true;
      }
      if (!loadedAny) {
        setError('Unable to reach Workflow or AWSE API.');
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

  const handleRunWorkflow = async (wf: SavedWorkflow) => {
    setBusyId(wf.id);
    setError(null);
    try {
      const exec = await executeWorkflow(wf.id, { input: {}, wait: false });
      router.push(`/workflows/execution?executionId=${encodeURIComponent(exec.id)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to execute workflow');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteWorkflow = async (id: string) => {
    setBusyId(id);
    try {
      await deleteWorkflow(id);
      setSavedWorkflows((prev) => prev.filter((w) => w.id !== id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to delete workflow');
    } finally {
      setBusyId(null);
    }
  };

  const q = search.trim().toLowerCase();
  const filteredWorkflows = useMemo(
    () =>
      !q
        ? savedWorkflows
        : savedWorkflows.filter(
            (w) =>
              w.name.toLowerCase().includes(q) ||
              w.description.toLowerCase().includes(q) ||
              w.status.toLowerCase().includes(q),
          ),
    [savedWorkflows, q],
  );

  const filteredRuns = useMemo(() => {
    if (!q) return awseRuns;
    return awseRuns.filter(
      (r) =>
        r.problem.toLowerCase().includes(q) ||
        r.domain.toLowerCase().includes(q) ||
        r.execution_id.toLowerCase().includes(q),
    );
  }, [awseRuns, q]);

  const activeWfCount = savedWorkflows.filter((w) => w.status === 'ACTIVE').length;
  const totalSchedules = savedWorkflows.reduce((acc, w) => acc + (w._count?.schedules ?? 0), 0);

  return (
    <ModuleLayout
      title="Workflow Automation & DAG Pipelines"
      subtitle="Server-executed multi-agent DAG pipelines with branching, human approvals, cron schedules & versioning"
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
            href="/workflows/create"
            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> New Workflow
          </Link>
        </div>
      }
    >
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="text-xs text-slate-400">Saved Automation DAGs</div>
            <div className="text-2xl font-bold text-white mt-1">{savedWorkflows.length}</div>
            <div className="text-xs text-emerald-400 mt-1 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> {activeWfCount} active in production
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="text-xs text-slate-400">Cron Schedules</div>
            <div className="text-2xl font-bold text-white mt-1">{totalSchedules}</div>
            <div className="text-xs text-indigo-400 mt-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" /> PostgreSQL-persisted triggers
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="text-xs text-slate-400">AWSE Syntheses</div>
            <div className="text-2xl font-bold text-white mt-1">{awseRuns.length}</div>
            <div className="text-xs text-slate-400 mt-1">Adaptive multi-agent runs</div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="relative w-full sm:max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search workflows or execution runs..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white placeholder-slate-500 focus:border-indigo-500 outline-none"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/workflows/templates"
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5"
            >
              <Layers className="w-3.5 h-3.5" /> Blueprints
            </Link>
            <Link
              href="/problem-understanding"
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-indigo-300 text-xs font-semibold flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" /> AWSE Synthesis
            </Link>
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              {error}
            </span>
            <button type="button" onClick={() => void loadData()} className="px-3 py-1 rounded-lg bg-rose-500/20 font-semibold">
              Retry
            </button>
          </div>
        )}

        {/* Saved Automation Workflows */}
        <div className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Automation Workflows ({filteredWorkflows.length})
          </h2>

          {loading && filteredWorkflows.length === 0 ? (
            <div className="h-40 rounded-2xl bg-slate-900/50 border border-slate-800 animate-pulse" />
          ) : filteredWorkflows.length === 0 ? (
            <div className="p-8 rounded-2xl bg-slate-900/50 border border-slate-800 text-center space-y-3">
              <Workflow className="w-8 h-8 text-slate-500 mx-auto" />
              <div className="text-sm font-semibold text-white">No saved workflows yet</div>
              <p className="text-xs text-slate-400">
                Create a DAG workflow from scratch or instantiate a blueprint with parallel agent, search, validation, and approval steps.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <Link
                  href="/workflows/create"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" /> Create Workflow
                </Link>
                <Link
                  href="/workflows/templates"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold"
                >
                  Browse Templates
                </Link>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredWorkflows.map((wf) => {
                const lastExec = wf.executions?.[0];
                const nodeCount = Array.isArray(wf.nodes) ? wf.nodes.length : 0;
                return (
                  <div
                    key={wf.id}
                    className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3 flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                            v{wf.version}
                          </span>
                          <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700">
                            {wf.status}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-slate-400">
                          {nodeCount} nodes · {wf._count?.executions ?? 0} runs
                        </span>
                      </div>

                      <Link href={`/workflows/${wf.id}`} className="block text-base font-bold text-white hover:text-indigo-300 transition-colors">
                        {wf.name}
                      </Link>
                      <p className="text-xs text-slate-400 line-clamp-2">
                        {wf.description || 'Server-executed DAG automation workflow'}
                      </p>

                      {lastExec && (
                        <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-2">
                          <span>Last run:</span>
                          <span className="font-mono text-slate-200">{lastExec.status}</span>
                          <span>• {lastExec.completedNodes}/{lastExec.totalNodes} nodes</span>
                          <span>• {lastExec.durationMs}ms</span>
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busyId === wf.id}
                          onClick={() => void handleRunWorkflow(wf)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1"
                        >
                          <Play className="w-3 h-3 fill-white" /> Run
                        </button>
                        <Link
                          href={`/workflows/editor?id=${encodeURIComponent(wf.id)}`}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                        >
                          Edit DAG
                        </Link>
                        <Link
                          href={`/workflows/${wf.id}`}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                        >
                          Details
                        </Link>
                      </div>
                      <button
                        type="button"
                        disabled={busyId === wf.id}
                        onClick={() => void handleDeleteWorkflow(wf.id)}
                        aria-label={`Delete ${wf.name}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Synthesized AWSE Runs */}
        <div className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Recent AWSE Synthesized Runs ({filteredRuns.length})
          </h2>
          {filteredRuns.length === 0 ? (
            <div className="p-6 rounded-2xl bg-slate-900/40 border border-slate-800 text-xs text-slate-400 flex items-center justify-between gap-3">
              <span>No AWSE runs match your filter yet.</span>
              <Link
                href="/problem-understanding"
                className="inline-flex items-center gap-1 text-indigo-400 hover:text-indigo-300 font-semibold"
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
      </div>
    </ModuleLayout>
  );
}
