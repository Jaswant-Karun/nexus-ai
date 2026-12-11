'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import ModuleLayout from '@/components/layout/ModuleLayout';
import WorkflowVerticalTimeline from '@/components/workflows/WorkflowVerticalTimeline';
import type { WorkflowFieldSchema } from '@/lib/workflow-schemas';
import {
  executeWorkflow,
  getWorkflow,
  restoreWorkflowVersion,
  type SavedWorkflow,
} from '@/services/workflow.service';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  History,
  Play,
  RefreshCw,
  RotateCcw,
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

function buildStarterInput(schema?: WorkflowFieldSchema | null): Record<string, unknown> {
  const props = schema?.properties;
  if (!props || typeof props !== 'object') {
    return { topic: 'Enterprise multi-agent automation analysis' };
  }
  const sample: Record<string, unknown> = {};
  for (const [key, def] of Object.entries(props)) {
    if (def.type === 'boolean') sample[key] = false;
    else if (def.type === 'number') sample[key] = def.minimum ?? 1;
    else if (def.type === 'array') sample[key] = [];
    else if (def.type === 'object') sample[key] = {};
    else sample[key] = `Sample ${key}`;
  }
  return sample;
}

export default function WorkflowDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const workflowId = params?.id ?? '';

  const [workflow, setWorkflow] = useState<SavedWorkflow | null>(null);
  const [inputText, setInputText] = useState('{\n  "topic": "Analyze operational workflow metrics"\n}');
  const [loading, setLoading] = useState(true);
  const [executing, setExecuting] = useState(false);
  const [restoring, setRestoring] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadWorkflow = useCallback(async () => {
    if (!workflowId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getWorkflow(workflowId);
      setWorkflow(data);
      setInputText(JSON.stringify(buildStarterInput(data.inputSchema), null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load workflow');
    } finally {
      setLoading(false);
    }
  }, [workflowId]);

  useEffect(() => {
    void loadWorkflow();
  }, [loadWorkflow]);

  const handleRun = async () => {
    if (!workflow) return;
    setExecuting(true);
    setError(null);
    try {
      const parsed = inputText.trim() ? (JSON.parse(inputText) as Record<string, unknown>) : {};
      const exec = await executeWorkflow(workflow.id, {
        input: parsed,
        triggerType: 'MANUAL',
        wait: false,
      });
      router.push(`/workflows/execution?executionId=${encodeURIComponent(exec.id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Execution failed');
    } finally {
      setExecuting(false);
    }
  };

  const handleRestore = async (version: number) => {
    if (!workflow) return;
    setRestoring(version);
    setError(null);
    setNotice(null);
    try {
      await restoreWorkflowVersion(workflow.id, version);
      await loadWorkflow();
      setNotice(`Restored version v${version} as a new active revision.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed');
    } finally {
      setRestoring(null);
    }
  };

  return (
    <ModuleLayout
      title={workflow?.name ?? 'Workflow Details'}
      subtitle={workflow?.description || 'Inspect DAG topology, execute on backend, restore versions, and review runs.'}
      badge={workflow ? `v${workflow.version} · ${workflow.status}` : undefined}
      subnav={workflowsSubnav}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/workflows"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </Link>
          {workflow && (
            <Link
              href={`/workflows/editor?id=${encodeURIComponent(workflow.id)}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20"
            >
              <Edit3 className="h-3.5 w-3.5" /> Edit DAG
            </Link>
          )}
          <button
            type="button"
            onClick={handleRun}
            disabled={executing || !workflow}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            {executing ? 'Starting...' : 'Run Workflow'}
          </button>
        </div>
      }
    >
      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/50 p-12 text-sm text-slate-400">
          <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> Loading workflow specification...
        </div>
      ) : !workflow ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
          Workflow not found.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* DAG Pipeline Steps */}
          <div className="lg:col-span-7 space-y-5">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">
                  DAG Steps ({workflow.nodes.length} nodes · {workflow.edges.length} edges)
                </h2>
                <span className="text-xs text-slate-400">
                  {workflow.dagValidation?.waves.length ?? 1} execution wave(s)
                </span>
              </div>
              <WorkflowVerticalTimeline nodes={workflow.nodes} edges={workflow.edges} />
            </div>

            {/* Recent Executions */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Recent Executions</h2>
                <Link
                  href="/workflows/history"
                  className="text-xs text-cyan-400 hover:underline"
                >
                  View all history
                </Link>
              </div>
              {!workflow.executions?.length ? (
                <p className="text-xs text-slate-400">
                  No executions yet. Click Run Workflow to trigger the backend DAG engine.
                </p>
              ) : (
                <div className="space-y-2">
                  {workflow.executions.map((ex) => (
                    <Link
                      key={ex.id}
                      href={`/workflows/execution?executionId=${encodeURIComponent(ex.id)}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2.5 text-xs hover:border-cyan-500/40"
                    >
                      <div>
                        <span className="font-semibold text-white">{ex.status}</span>
                        <span className="ml-2 text-slate-400">
                          v{ex.workflowVersion} · {ex.triggerType}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-slate-400">
                        <span>
                          {ex.completedNodes}/{ex.totalNodes} nodes
                        </span>
                        <span>{ex.durationMs}ms</span>
                        <ArrowUpRight className="h-3.5 w-3.5 text-cyan-400" />
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Run Input + Versions + Schedules */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
              <h2 className="text-sm font-semibold text-white">Run Workflow Input JSON</h2>
              <textarea
                rows={6}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-200 outline-none focus:border-cyan-500"
              />
              <button
                type="button"
                onClick={handleRun}
                disabled={executing}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Play className="h-4 w-4" />
                {executing ? 'Starting Execution...' : 'Execute Workflow Now'}
              </button>
            </div>

            {/* Version History */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
                <History className="h-4 w-4 text-cyan-400" /> Version History
              </h2>
              {!workflow.versions?.length ? (
                <p className="text-xs text-slate-400">Only current version v{workflow.version} exists.</p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {workflow.versions.map((ver) => (
                    <div
                      key={ver.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-white">v{ver.version}</p>
                        <p className="text-slate-400">{ver.changelog ?? 'Saved revision'}</p>
                      </div>
                      {ver.version === workflow.version ? (
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                          Current
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleRestore(ver.version)}
                          disabled={restoring === ver.version}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-slate-200 hover:bg-slate-800"
                        >
                          <RotateCcw className="h-3 w-3" />
                          {restoring === ver.version ? 'Restoring...' : 'Restore'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Attached Schedules */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Calendar className="h-4 w-4 text-amber-400" /> Schedules
                </h2>
                <Link href="/workflows/scheduler" className="text-xs text-cyan-400 hover:underline">
                  Manage
                </Link>
              </div>
              {!workflow.schedules?.length ? (
                <p className="text-xs text-slate-400">No recurring cron schedules attached.</p>
              ) : (
                <div className="space-y-2">
                  {workflow.schedules.map((sc) => (
                    <div
                      key={sc.id}
                      className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-white">{sc.name}</span>
                        <span
                          className={
                            sc.enabled ? 'text-emerald-400' : 'text-slate-500'
                          }
                        >
                          {sc.enabled ? 'Enabled' : 'Paused'}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-cyan-300">{sc.cronExpr}</p>
                      <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-400">
                        <Clock className="h-3 w-3" /> Next: {new Date(sc.nextRunAt).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </ModuleLayout>
  );
}
