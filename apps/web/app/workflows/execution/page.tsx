'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import WorkflowVerticalTimeline from '@/components/workflows/WorkflowVerticalTimeline';
import {
  cancelAwseExecution,
  executeAgentCouncil,
  getAwseExecutionDetail,
  retryAwseExecution,
  type OrchestrationResponse,
} from '@/services/orchestration.service';
import {
  approveWorkflowExecutionApi,
  cancelWorkflowExecutionApi,
  getWorkflowExecution,
  listWorkflowExecutions,
  retryWorkflowExecutionApi,
  type WorkflowExecutionDetail,
  type WorkflowExecutionSummary,
} from '@/services/workflow.service';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  GitBranch,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  XCircle,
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

function ExecutionContent() {
  const router = useRouter();
  const params = useSearchParams();
  const executionIdParam = params.get('executionId') ?? '';
  const awseIdParam = params.get('id') ?? '';

  // DAG execution state
  const [dagExec, setDagExec] = useState<WorkflowExecutionDetail | null>(null);
  const [recentDagExecs, setRecentDagExecs] = useState<WorkflowExecutionSummary[]>([]);
  const [dagBusy, setDagBusy] = useState(false);

  // AWSE execution state (preserved for ?id=... or AWSE runner mode)
  const [problem, setProblem] = useState(
    'Design a resilient customer onboarding and RAG document verification workflow.',
  );
  const [awseExec, setAwseExec] = useState<OrchestrationResponse | null>(null);
  const [runningAwse, setRunningAwse] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchDagExec = useCallback(async (id: string) => {
    try {
      const detail = await getWorkflowExecution(id);
      setDagExec(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load DAG execution');
    }
  }, []);

  useEffect(() => {
    if (executionIdParam) {
      setError(null);
      void fetchDagExec(executionIdParam);
      return;
    }
    if (awseIdParam) {
      getAwseExecutionDetail(awseIdParam)
        .then(setAwseExec)
        .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load AWSE execution'));
      return;
    }
    listWorkflowExecutions({ limit: 8 })
      .then(setRecentDagExecs)
      .catch(() => setRecentDagExecs([]));
  }, [executionIdParam, awseIdParam, fetchDagExec]);

  useEffect(() => {
    if (!dagExec || !['PENDING', 'RUNNING'].includes(dagExec.status)) return;
    const timer = setInterval(() => {
      void fetchDagExec(dagExec.id);
    }, 1500);
    return () => clearInterval(timer);
  }, [dagExec, fetchDagExec]);

  const handleDagCancel = async () => {
    if (!dagExec) return;
    setDagBusy(true);
    setError(null);
    try {
      setDagExec(await cancelWorkflowExecutionApi(dagExec.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed');
    } finally {
      setDagBusy(false);
    }
  };

  const handleDagRetry = async () => {
    if (!dagExec) return;
    setDagBusy(true);
    setError(null);
    try {
      setDagExec(await retryWorkflowExecutionApi(dagExec.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retry failed');
    } finally {
      setDagBusy(false);
    }
  };

  const handleDagApprove = async (decision: 'approve' | 'reject', note?: string) => {
    if (!dagExec) return;
    setDagBusy(true);
    setError(null);
    try {
      setDagExec(await approveWorkflowExecutionApi(dagExec.id, decision, note));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Approval update failed');
    } finally {
      setDagBusy(false);
    }
  };

  const handleAwseRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!problem.trim()) return;
    setRunningAwse(true);
    setError(null);
    try {
      const res = await executeAgentCouncil({ problem: problem.trim(), execution_mode: 'auto' });
      setAwseExec(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Execution failed');
    } finally {
      setRunningAwse(false);
    }
  };

  const handleAwseCancel = async () => {
    if (!awseExec?.execution.execution_id) return;
    setRunningAwse(true);
    try {
      setAwseExec(await cancelAwseExecution(awseExec.execution.execution_id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed');
    } finally {
      setRunningAwse(false);
    }
  };

  const handleAwseRetryFailed = async () => {
    if (!awseExec?.execution.execution_id) return;
    setRunningAwse(true);
    try {
      setAwseExec(await retryAwseExecution(awseExec.execution.execution_id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retry failed');
    } finally {
      setRunningAwse(false);
    }
  };

  return (
    <ModuleLayout
      title={dagExec ? `DAG Execution · ${dagExec.workflow?.name ?? dagExec.id}` : 'Live Workflow Execution'}
      subtitle="Real-time server DAG telemetry, human approval gates, retries, cancellation, and AWSE pipeline runs."
      badge={dagExec ? dagExec.status : awseExec?.execution.status}
      subnav={workflowsSubnav}
      actions={
        <div className="flex flex-wrap gap-2">
          {dagExec?.workflowId && (
            <Link
              href={`/workflows/${encodeURIComponent(dagExec.workflowId)}`}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700"
            >
              Workflow Detail
            </Link>
          )}
          <Link
            href="/problem-understanding"
            className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5 text-indigo-400" /> Full AWSE Cockpit
          </Link>
        </div>
      }
    >
      <div className="space-y-6">
        {error && (
          <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Mode 1: Persisted Workflow DAG Execution (?executionId=...) */}
        {dagExec && (
          <div className="space-y-5">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <GitBranch className="h-4 w-4 text-cyan-400" />
                  <span className="font-mono text-indigo-300">{dagExec.id}</span>
                  <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 font-semibold text-white">
                    {dagExec.status}
                  </span>
                </div>
                <div className="text-slate-400">
                  Version v{dagExec.workflowVersion} · Trigger: {dagExec.triggerType} ·{' '}
                  {dagExec.completedNodes}/{dagExec.totalNodes} completed · {dagExec.failedNodes} failed ·{' '}
                  {dagExec.skippedNodes} skipped · {dagExec.durationMs}ms · {dagExec.tokensUsed} tokens ($
                  {dagExec.costUsd.toFixed(4)})
                </div>
                {dagExec.error && <p className="text-rose-300">{dagExec.error}</p>}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => fetchDagExec(dagExec.id)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh
                </button>
                {['PENDING', 'RUNNING'].includes(dagExec.status) && (
                  <button
                    type="button"
                    onClick={handleDagCancel}
                    disabled={dagBusy}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
                  >
                    <Square className="h-3.5 w-3.5" /> Cancel Run
                  </button>
                )}
                {['FAILED', 'CANCELLED'].includes(dagExec.status) && (
                  <button
                    type="button"
                    onClick={handleDagRetry}
                    disabled={dagBusy}
                    className="inline-flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Retry Execution
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                <h2 className="mb-3 text-sm font-semibold text-white">
                  Step Execution Timeline (Sequential & Parallel Waves)
                </h2>
                <WorkflowVerticalTimeline
                  nodes={dagExec.workflow?.nodes ?? []}
                  edges={dagExec.workflow?.edges ?? []}
                  nodeExecutions={dagExec.nodeExecutions}
                  onApprove={handleDagApprove}
                  busyApproval={dagBusy}
                />
              </div>

              <div className="lg:col-span-5 space-y-4">
                <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Execution Input & Final Output
                  </h3>
                  <div className="space-y-3">
                    <div>
                      <p className="mb-1 text-[11px] text-slate-400">Input Payload</p>
                      <pre className="max-h-36 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-2.5 font-mono text-[11px] text-slate-300">
                        {JSON.stringify(dagExec.input ?? {}, null, 2)}
                      </pre>
                    </div>
                    {dagExec.output && (
                      <div>
                        <p className="mb-1 text-[11px] text-emerald-400">Aggregated Output</p>
                        <pre className="max-h-56 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-2.5 font-mono text-[11px] text-emerald-200">
                          {JSON.stringify(dagExec.output, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Structured Execution Logs ({dagExec.logs.length})
                  </h3>
                  <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[11px]">
                    {dagExec.logs.map((log) => (
                      <div key={log.id} className="leading-relaxed">
                        <span className="text-slate-500">
                          {new Date(log.createdAt).toLocaleTimeString()}
                        </span>{' '}
                        <span
                          className={
                            log.level === 'error'
                              ? 'text-rose-400'
                              : log.level === 'warn'
                                ? 'text-amber-400'
                                : 'text-cyan-400'
                          }
                        >
                          [{log.event}]
                        </span>{' '}
                        <span className="text-slate-200">{log.message}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Recent DAG runs quick selector if landed on /workflows/execution without params */}
        {!executionIdParam && !awseIdParam && recentDagExecs.length > 0 && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
              <Clock className="h-4 w-4 text-cyan-400" /> Recent DAG Workflow Executions
            </h2>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {recentDagExecs.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() =>
                    router.push(`/workflows/execution?executionId=${encodeURIComponent(ex.id)}`)
                  }
                  className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-left hover:border-cyan-500/40"
                >
                  <p className="truncate text-xs font-semibold text-white">
                    {ex.workflow?.name ?? ex.workflowId}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {ex.status} · {ex.completedNodes}/{ex.totalNodes} nodes · {ex.durationMs}ms
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Mode 2: AWSE Live Execution */}
        {!executionIdParam && (
          <>
            <form
              onSubmit={handleAwseRun}
              className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3"
            >
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-300 block">
                AWSE Dynamic Goal / Problem Specification
              </label>
              <textarea
                rows={3}
                value={problem}
                onChange={(e) => setProblem(e.target.value)}
                className="w-full p-3 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white focus:border-indigo-500 outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-400">
                  Executes live registered agents with stage parallelization and retries.
                </span>
                <div className="flex flex-wrap gap-2">
                  {awseExec && awseExec.execution.status === 'running' && (
                    <button
                      type="button"
                      onClick={handleAwseCancel}
                      disabled={runningAwse}
                      className="px-3 py-2 rounded-xl bg-amber-600/20 border border-amber-500/40 text-amber-200 text-xs font-semibold flex items-center gap-1.5"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Cancel
                    </button>
                  )}
                  {awseExec && awseExec.execution.failed_nodes.length > 0 && (
                    <button
                      type="button"
                      onClick={handleAwseRetryFailed}
                      disabled={runningAwse}
                      className="px-3 py-2 rounded-xl bg-cyan-600/20 border border-cyan-500/40 text-cyan-200 text-xs font-semibold flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Recover Failed
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={runningAwse}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Play className="w-3.5 h-3.5 fill-white" />
                    {runningAwse ? 'Running AWSE...' : 'Synthesize & Execute'}
                  </button>
                </div>
              </div>
            </form>

            {awseExec && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-mono text-indigo-300">{awseExec.execution.execution_id}</div>
                    <div className="text-slate-400 mt-0.5">
                      Domain: <strong className="text-white">{awseExec.domain}</strong> • Complexity:{' '}
                      <strong className="text-white">{awseExec.complexity}</strong> • Confidence:{' '}
                      <strong className="text-emerald-400">{awseExec.confidence}%</strong>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 font-semibold text-white">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>
                      {awseExec.execution.completed_nodes.length}/{awseExec.workflow.length} nodes completed (
                      {awseExec.execution.status})
                    </span>
                  </div>
                </div>

                <div className="space-y-3">
                  {awseExec.workflow.map((node) => (
                    <div
                      key={node.id}
                      className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-white">{node.name}</div>
                          <div className="text-[11px] font-mono text-slate-400">
                            {node.id} • {node.execution_mode} • stage {node.stage ?? 0}
                            {node.depends_on.length > 0 ? ` • depends on ${node.depends_on.join(', ')}` : ''}
                          </div>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-800 text-slate-200 border border-slate-700">
                          {node.status}
                        </span>
                      </div>
                      {node.error && <p className="text-xs text-rose-300">{node.error}</p>}
                      {node.output && (
                        <pre className="whitespace-pre-wrap text-xs text-slate-300 bg-slate-950 p-3 rounded-xl border border-slate-800/80 max-h-52 overflow-y-auto">
                          {node.output}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </ModuleLayout>
  );
}

export default function WorkflowExecutionPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-400">Loading execution console...</div>}>
      <ExecutionContent />
    </Suspense>
  );
}
