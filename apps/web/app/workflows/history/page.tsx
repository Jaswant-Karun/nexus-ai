'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  listAwseExecutions,
  type AwseExecutionSummary,
} from '@/services/orchestration.service';
import {
  listWorkflowExecutions,
  type WorkflowExecutionSummary,
} from '@/services/workflow.service';
import {
  AlertCircle,
  ArrowUpRight,
  Clock,
  GitBranch,
  GitFork,
  RefreshCw,
  Search,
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

export default function WorkflowHistoryPage() {
  const [tab, setTab] = useState<'dag' | 'awse'>('dag');
  const [dagRuns, setDagRuns] = useState<WorkflowExecutionSummary[]>([]);
  const [awseRuns, setAwseRuns] = useState<AwseExecutionSummary[]>([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dagRes, awseRes] = await Promise.allSettled([
        listWorkflowExecutions({
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          limit: 50,
        }),
        listAwseExecutions(50),
      ]);
      if (dagRes.status === 'fulfilled') setDagRuns(dagRes.value);
      if (awseRes.status === 'fulfilled') setAwseRuns(awseRes.value);
      if (dagRes.status === 'rejected' && awseRes.status === 'rejected') {
        throw dagRes.reason;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load workflow history');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const filteredDag = dagRuns.filter(
    (r) =>
      !query.trim() ||
      (r.workflow?.name ?? r.workflowId).toLowerCase().includes(query.toLowerCase()) ||
      r.id.toLowerCase().includes(query.toLowerCase()) ||
      r.triggerType.toLowerCase().includes(query.toLowerCase()),
  );

  const filteredAwse = awseRuns.filter(
    (r) =>
      !query.trim() ||
      r.problem.toLowerCase().includes(query.toLowerCase()) ||
      r.domain.toLowerCase().includes(query.toLowerCase()) ||
      r.execution_id.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <ModuleLayout
      title="Workflow Execution History"
      subtitle="Audited server-side DAG executions and AWSE runs persisted across restarts."
      badge={`${dagRuns.length} DAG · ${awseRuns.length} AWSE`}
      subnav={workflowsSubnav}
      actions={
        <button
          type="button"
          onClick={() => void loadHistory()}
          disabled={loading}
          className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTab('dag')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                tab === 'dag'
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-white'
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" /> DAG Workflow Runs ({filteredDag.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('awse')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                tab === 'awse'
                  ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40'
                  : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-white'
              }`}
            >
              <GitFork className="h-3.5 w-3.5" /> AWSE Synthesis Runs ({filteredAwse.length})
            </button>
          </div>

          {tab === 'dag' && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-200 outline-none"
            >
              <option value="ALL">All Statuses</option>
              <option value="COMPLETED">Completed</option>
              <option value="PAUSED_APPROVAL">Paused Approval</option>
              <option value="RUNNING">Running</option>
              <option value="FAILED">Failed</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          )}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter executions by workflow name, domain, trigger, or ID..."
            className="w-full pl-10 pr-4 py-2.5 bg-slate-900/70 border border-slate-800 rounded-xl text-xs sm:text-sm text-white placeholder:text-slate-500 outline-none focus:border-cyan-500/50"
          />
        </div>

        {error && (
          <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400" /> {error}
            </span>
            <button onClick={() => void loadHistory()} className="underline">
              Retry
            </button>
          </div>
        )}

        {loading && dagRuns.length === 0 && awseRuns.length === 0 ? (
          <div className="h-48 rounded-2xl bg-slate-900/50 border border-slate-800 animate-pulse" />
        ) : tab === 'dag' ? (
          filteredDag.length === 0 ? (
            <div className="p-10 rounded-2xl bg-slate-900/50 border border-slate-800 text-center space-y-2">
              <GitBranch className="w-8 h-8 text-slate-500 mx-auto" />
              <div className="text-sm font-semibold text-white">No DAG workflow runs yet</div>
              <p className="text-xs text-slate-400">
                Create or run a workflow in the DAG Editor or Scheduler to record execution telemetry.
              </p>
            </div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto rounded-2xl bg-slate-900/60 border border-slate-800">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                      <th className="py-3 px-4">Workflow</th>
                      <th className="py-3 px-4">Trigger</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Nodes</th>
                      <th className="py-3 px-4">Latency</th>
                      <th className="py-3 px-4">Tokens / Cost</th>
                      <th className="py-3 px-4 text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {filteredDag.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-800/30">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-white">
                            {r.workflow?.name ?? r.workflowId}
                          </div>
                          <div className="font-mono text-[11px] text-slate-400">
                            v{r.workflowVersion} · {r.id.slice(0, 12)}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-300">{r.triggerType}</td>
                        <td className="py-3 px-4 font-semibold text-slate-200">{r.status}</td>
                        <td className="py-3 px-4 font-mono text-slate-300">
                          {r.completedNodes}/{r.totalNodes}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-300">{r.durationMs}ms</td>
                        <td className="py-3 px-4 font-mono text-slate-300">
                          {r.tokensUsed} (${r.costUsd.toFixed(4)})
                        </td>
                        <td className="py-3 px-4 text-right">
                          <Link
                            href={`/workflows/execution?executionId=${encodeURIComponent(r.id)}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-cyan-600 text-slate-200 hover:text-white font-semibold"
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
                {filteredDag.map((r) => (
                  <Link
                    key={`dag-m-${r.id}`}
                    href={`/workflows/execution?executionId=${encodeURIComponent(r.id)}`}
                    className="block p-4 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white truncate">
                        {r.workflow?.name ?? r.workflowId}
                      </span>
                      <span className="text-[11px] font-semibold text-cyan-300">{r.status}</span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>
                        v{r.workflowVersion} · {r.triggerType} ({r.completedNodes}/{r.totalNodes})
                      </span>
                      <span>{r.durationMs}ms</span>
                    </div>
                  </Link>
                ))}
              </div>
            </>
          )
        ) : filteredAwse.length === 0 ? (
          <div className="p-10 rounded-2xl bg-slate-900/50 border border-slate-800 text-center space-y-2">
            <GitFork className="w-8 h-8 text-slate-500 mx-auto" />
            <div className="text-sm font-semibold text-white">No AWSE runs found</div>
            <p className="text-xs text-slate-400">Run a problem through AWSE Synthesis to record history.</p>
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
                  {filteredAwse.map((r) => (
                    <tr key={r.execution_id} className="hover:bg-slate-800/30">
                      <td className="py-3 px-4 font-mono text-indigo-300 whitespace-nowrap">
                        {r.execution_id}
                      </td>
                      <td className="py-3 px-4 text-white max-w-md truncate">{r.problem}</td>
                      <td className="py-3 px-4 text-slate-300">{r.domain}</td>
                      <td className="py-3 px-4 font-semibold text-slate-200">{r.status}</td>
                      <td className="py-3 px-4 font-mono text-slate-300">
                        {r.completed_nodes}/{r.total_nodes}
                      </td>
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
              {filteredAwse.map((r) => (
                <Link
                  key={`m-${r.execution_id}`}
                  href={`/workflows/execution?id=${encodeURIComponent(r.execution_id)}`}
                  className="block p-4 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-indigo-300">{r.execution_id}</span>
                    <span className="text-[11px] font-semibold text-emerald-400">
                      {r.confidence}% • {r.status}
                    </span>
                  </div>
                  <p className="text-xs text-white line-clamp-2">{r.problem}</p>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      {r.domain} ({r.completed_nodes}/{r.total_nodes} nodes)
                    </span>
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
