'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  cancelAwseExecution,
  executeAgentCouncil,
  getAwseExecutionDetail,
  retryAwseExecution,
  type OrchestrationResponse,
} from '@/services/orchestration.service';
import { AlertCircle, CheckCircle2, Play, RotateCcw, Sparkles, XCircle } from 'lucide-react';

const workflowsSubnav = [
  { label: 'Workflows Hub', href: '/workflows' },
  { label: 'AWSE Synthesis', href: '/problem-understanding' },
  { label: 'New Workflow', href: '/workflows/create' },
  { label: 'DAG Editor', href: '/workflows/editor' },
  { label: 'Live Execution', href: '/workflows/execution' },
  { label: 'Run History', href: '/workflows/history' },
];

function ExecutionContent() {
  const searchParams = useSearchParams();
  const executionId = searchParams?.get('id') || '';

  const [problem, setProblem] = useState(
    'Design an automated CI security verification and release approval workflow with dependency auditing.',
  );
  const [execution, setExecution] = useState<OrchestrationResponse | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadExisting = useCallback(async (id: string) => {
    setRunning(true);
    setError(null);
    try {
      const detail = await getAwseExecutionDetail(id);
      setExecution(detail);
      setProblem(detail.problem);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load workflow execution');
    } finally {
      setRunning(false);
    }
  }, []);

  useEffect(() => {
    if (executionId) {
      void loadExisting(executionId);
    }
  }, [executionId, loadExisting]);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problem.trim().length < 10) {
      setError('Enter at least 10 characters to synthesize and run a workflow.');
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const res = await executeAgentCouncil({ problem: problem.trim() });
      setExecution(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Execution failed');
    } finally {
      setRunning(false);
    }
  };

  const handleCancel = async () => {
    if (!execution) return;
    setRunning(true);
    try {
      setExecution(await cancelAwseExecution(execution.execution.execution_id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed');
    } finally {
      setRunning(false);
    }
  };

  const handleRetryFailed = async () => {
    if (!execution) return;
    setRunning(true);
    setError(null);
    try {
      setExecution(await retryAwseExecution(execution.execution.execution_id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recovery failed');
    } finally {
      setRunning(false);
    }
  };

  return (
    <ModuleLayout
      title="AWSE Live Workflow Execution"
      subtitle="Run adaptive multi-agent DAG stages, inspect step telemetry, and recover failed nodes"
      subnav={workflowsSubnav}
      actions={
        <Link
          href="/problem-understanding"
          className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
        >
          <Sparkles className="w-3.5 h-3.5 text-indigo-400" /> Full AWSE Cockpit
        </Link>
      }
    >
      <div className="space-y-6">
        <form onSubmit={handleRun} className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-300 block">
            Goal / Problem Specification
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
              {execution && execution.execution.status === 'running' && (
                <button
                  type="button"
                  onClick={handleCancel}
                  disabled={running}
                  className="px-3 py-2 rounded-xl bg-amber-600/20 border border-amber-500/40 text-amber-200 text-xs font-semibold flex items-center gap-1.5"
                >
                  <XCircle className="w-3.5 h-3.5" /> Cancel
                </button>
              )}
              {execution && execution.execution.failed_nodes.length > 0 && (
                <button
                  type="button"
                  onClick={handleRetryFailed}
                  disabled={running}
                  className="px-3 py-2 rounded-xl bg-cyan-600/20 border border-cyan-500/40 text-cyan-200 text-xs font-semibold flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Recover Failed
                </button>
              )}
              <button
                type="submit"
                disabled={running}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5 fill-white" />
                {running ? 'Running AWSE...' : 'Synthesize & Execute'}
              </button>
            </div>
          </div>
        </form>

        {error && (
          <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {execution && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-mono text-indigo-300">{execution.execution.execution_id}</div>
                <div className="text-slate-400 mt-0.5">
                  Domain: <strong className="text-white">{execution.domain}</strong> • Complexity:{' '}
                  <strong className="text-white">{execution.complexity}</strong> • Confidence:{' '}
                  <strong className="text-emerald-400">{execution.confidence}%</strong>
                </div>
              </div>
              <div className="flex items-center gap-2 font-semibold text-white">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>
                  {execution.execution.completed_nodes.length}/{execution.workflow.length} nodes completed ({execution.execution.status})
                </span>
              </div>
            </div>

            <div className="space-y-3">
              {execution.workflow.map((node) => (
                <div key={node.id} className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-2">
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
