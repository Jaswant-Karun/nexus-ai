'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import WorkflowVerticalTimeline from '@/components/workflows/WorkflowVerticalTimeline';
import { generateWorkflow } from '@/lib/ai-client';
import {
  WORKFLOW_BLUEPRINTS,
  validateWorkflowDag,
  type DagEdge,
  type DagNode,
  type DagNodeKind,
} from '@/lib/workflow-schemas';
import {
  approveWorkflowExecutionApi,
  cancelWorkflowExecutionApi,
  createWorkflow,
  executeWorkflow,
  getWorkflowExecution,
  retryWorkflowExecutionApi,
  updateWorkflow,
  type WorkflowExecutionDetail,
} from '@/services/workflow.service';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  GitBranch,
  Layers,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Square,
  Zap,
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

const QUICK_GOALS = [
  {
    label: 'Smart Irrigation Advisory',
    goal: 'Research low-cost IoT smart irrigation strategies for small farmers, verify local knowledge docs, synthesize deployment steps, and require approval before dispatching.',
    input: { topic: 'Low-cost smart irrigation system for small farmers', requireApproval: false },
  },
  {
    label: 'Support Ticket Triage',
    goal: 'Search documentation and web advisories for escalated customer incident tickets, classify severity, validate schema output, and route critical findings.',
    input: { topic: 'Production webhook delivery timeout incident', requireApproval: true },
  },
  {
    label: 'E-Commerce Fraud Check',
    goal: 'Evaluate order anomaly signals, search historical fraud patterns, validate compliance criteria, and produce a decision report.',
    input: { topic: 'High-value cross-border order risk review', requireApproval: false },
  },
];

export default function WorkflowOrchestratorPage() {
  const [workflowId, setWorkflowId] = useState<string | null>(null);
  const [workflowName, setWorkflowName] = useState(WORKFLOW_BLUEPRINTS[0].title);
  const [workflowDesc, setWorkflowDesc] = useState(WORKFLOW_BLUEPRINTS[0].description);
  const [nodes, setNodes] = useState<DagNode[]>(WORKFLOW_BLUEPRINTS[0].nodes);
  const [edges, setEdges] = useState<DagEdge[]>(WORKFLOW_BLUEPRINTS[0].edges);

  const [goalPrompt, setGoalPrompt] = useState(QUICK_GOALS[0].goal);
  const [runInputText, setRunInputText] = useState(JSON.stringify(QUICK_GOALS[0].input, null, 2));
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    WORKFLOW_BLUEPRINTS[0].nodes[0]?.id ?? null,
  );

  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [execution, setExecution] = useState<WorkflowExecutionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const validation = useMemo(() => validateWorkflowDag(nodes, edges), [nodes, edges]);
  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const execByNode = useMemo(
    () => new Map((execution?.nodeExecutions ?? []).map((n) => [n.nodeId, n])),
    [execution],
  );

  const pollExecution = useCallback(async (execId: string) => {
    try {
      const detail = await getWorkflowExecution(execId);
      setExecution(detail);
    } catch {
      // ignore transient polling failure
    }
  }, []);

  useEffect(() => {
    if (!execution || !['PENDING', 'RUNNING'].includes(execution.status)) return;
    const timer = setInterval(() => {
      void pollExecution(execution.id);
    }, 1500);
    return () => clearInterval(timer);
  }, [execution, pollExecution]);

  const handleGenerateDag = async () => {
    if (!goalPrompt.trim()) return;
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await generateWorkflow({
        goal: goalPrompt.trim(),
        available_agents: ['researcher', 'analyst', 'critic', 'validator', 'summarizer'],
        available_tools: ['search', 'document_rag', 'validation', 'approval'],
        max_nodes: 8,
        model: 'auto',
      });
      const mappedNodes: DagNode[] = res.workflow.nodes.map((n, idx) => ({
        id: n.id,
        kind: (n.kind as DagNodeKind) || 'agent',
        label: n.label,
        config: { ...(n.config ?? {}), description: n.description },
        position: n.position ?? { x: idx, y: 0 },
      }));
      setWorkflowId(null);
      setWorkflowName(res.workflow.name || 'Generated DAG Workflow');
      setWorkflowDesc(res.workflow.description || goalPrompt.trim());
      setNodes(mappedNodes);
      setEdges(res.workflow.edges);
      setSelectedNodeId(mappedNodes[0]?.id ?? null);
      setExecution(null);
      setNotice('Generated a fresh multi-agent DAG. Ready to save and run on the server.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate workflow DAG');
    } finally {
      setGenerating(false);
    }
  };

  const persistWorkflow = async (): Promise<string> => {
    if (workflowId) {
      const updated = await updateWorkflow(workflowId, {
        name: workflowName,
        description: workflowDesc,
        status: 'ACTIVE',
        nodes,
        edges,
        changelog: 'Updated from Workflow Orchestrator',
      });
      return updated.id;
    }
    const created = await createWorkflow({
      name: workflowName,
      description: workflowDesc,
      status: 'ACTIVE',
      nodes,
      edges,
      changelog: 'Created from Workflow Orchestrator',
    });
    setWorkflowId(created.id);
    return created.id;
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const id = await persistWorkflow();
      setNotice(`Saved workflow (${id}) cleanly to PostgreSQL.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save workflow');
    } finally {
      setSaving(false);
    }
  };

  const handleExecuteOnServer = async () => {
    setExecuting(true);
    setError(null);
    setNotice(null);
    try {
      const parsedInput = runInputText.trim()
        ? (JSON.parse(runInputText) as Record<string, unknown>)
        : {};
      const id = await persistWorkflow();
      const exec = await executeWorkflow(id, {
        input: parsedInput,
        triggerType: 'MANUAL',
        wait: false,
      });
      setExecution(exec);
      setNotice(`Execution ${exec.id} started on backend DAG engine.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start workflow execution');
    } finally {
      setExecuting(false);
    }
  };

  const handleCancel = async () => {
    if (!execution) return;
    setBusyAction(true);
    try {
      const updated = await cancelWorkflowExecutionApi(execution.id);
      setExecution(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRetry = async () => {
    if (!execution) return;
    setBusyAction(true);
    try {
      const updated = await retryWorkflowExecutionApi(execution.id);
      setExecution(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retry failed');
    } finally {
      setBusyAction(false);
    }
  };

  const handleApprove = async (decision: 'approve' | 'reject', note?: string) => {
    if (!execution) return;
    setBusyAction(true);
    try {
      const updated = await approveWorkflowExecutionApi(execution.id, decision, note);
      setExecution(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Approval action failed');
    } finally {
      setBusyAction(false);
    }
  };

  const addQuickNode = (kind: DagNodeKind) => {
    const id = `n_${nodes.length + 1}_${Date.now().toString(36).slice(-3)}`;
    const newNode: DagNode = {
      id,
      kind,
      label: `${kind.toUpperCase()} Step ${nodes.length + 1}`,
      config:
        kind === 'agent'
          ? { agentType: 'researcher', prompt: 'Analyze {{input.topic}}' }
          : kind === 'search'
            ? { query: '{{input.topic}}', topK: 5 }
            : kind === 'document'
              ? { query: '{{input.topic}}', topK: 5 }
              : {},
      position: { x: nodes.length, y: 0 },
    };
    setNodes((prev) => [...prev, newNode]);
    if (selectedNodeId) {
      setEdges((prev) => [
        ...prev,
        { id: `e_${Date.now().toString(36)}`, source: selectedNodeId, target: id },
      ]);
    }
    setSelectedNodeId(id);
    setWorkflowId(null);
  };

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null;

  return (
    <ModuleLayout
      title="Workflow Orchestrator"
      subtitle="Generate, inspect, persist, and execute server-side multi-agent DAG automation pipelines."
      badge={execution ? execution.status : 'Server DAG'}
      subnav={workflowsSubnav}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !validation.valid}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            <Save className="h-4 w-4 text-cyan-400" />
            {saving ? 'Saving...' : workflowId ? 'Update Saved' : 'Save Workflow'}
          </button>
          {workflowId && (
            <Link
              href={`/workflows/editor?id=${encodeURIComponent(workflowId)}`}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              Full Editor <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          )}
          <button
            type="button"
            onClick={handleExecuteOnServer}
            disabled={executing || !validation.valid}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            {executing ? 'Executing...' : 'Save & Run DAG'}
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

      {/* AI Workflow Generator Bar */}
      <div className="mb-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-white">AI Workflow DAG Generator</h2>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_GOALS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setGoalPrompt(preset.goal);
                  setRunInputText(JSON.stringify(preset.input, null, 2));
                }}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-cyan-500/40 hover:text-white"
              >
                + {preset.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={goalPrompt}
            onChange={(e) => setGoalPrompt(e.target.value)}
            placeholder="Describe the automation goal to synthesize an executable DAG..."
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-cyan-500"
          />
          <button
            type="button"
            onClick={handleGenerateDag}
            disabled={generating || !goalPrompt.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {generating ? 'Synthesizing...' : 'Generate DAG'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Main Pipeline View */}
        <div className="lg:col-span-8 space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <input
                  value={workflowName}
                  onChange={(e) => setWorkflowName(e.target.value)}
                  className="bg-transparent text-base font-semibold text-white outline-none focus:underline"
                />
                <p className="text-xs text-slate-400">
                  {validation.valid
                    ? `${nodes.length} nodes · ${validation.waves.length} parallel waves · Ready for server execution`
                    : validation.errors.join('; ')}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(['trigger', 'search', 'document', 'agent', 'validation', 'approval', 'action'] as DagNodeKind[]).map(
                  (kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => addQuickNode(kind)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-300 hover:border-cyan-500/40"
                    >
                      <Plus className="h-3 w-3" /> {kind}
                    </button>
                  ),
                )}
              </div>
            </div>

            {/* Desktop Wave Flow */}
            <div className="hidden md:block space-y-3">
              {validation.waves.map((wave, wIdx) => (
                <div
                  key={wIdx}
                  className="rounded-xl border border-slate-800 bg-slate-950/60 p-3"
                >
                  <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <span>Execution Wave {wIdx + 1}</span>
                    <span>{wave.length > 1 ? `${wave.length} Parallel Nodes` : 'Sequential'}</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {wave.map((nid) => {
                      const node = nodeMap.get(nid);
                      if (!node) return null;
                      const nodeRun = execByNode.get(node.id);
                      const isSelected = selectedNodeId === node.id;
                      return (
                        <button
                          key={node.id}
                          type="button"
                          onClick={() => setSelectedNodeId(node.id)}
                          className={`rounded-xl border p-3 text-left transition ${
                            isSelected
                              ? 'border-cyan-400 bg-cyan-950/25'
                              : 'border-slate-800 bg-slate-900 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-cyan-300">
                              {node.kind}
                            </span>
                            {nodeRun && (
                              <span className="text-[10px] font-semibold text-slate-300">
                                {nodeRun.status} ({nodeRun.durationMs}ms)
                              </span>
                            )}
                          </div>
                          <p className="mt-1.5 text-sm font-medium text-white">{node.label}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Mobile Vertical Step Timeline */}
            <div className="md:hidden">
              <WorkflowVerticalTimeline
                nodes={nodes}
                edges={edges}
                nodeExecutions={execution?.nodeExecutions}
                selectedNodeId={selectedNodeId}
                onSelectNode={(n) => setSelectedNodeId(n.id)}
                onApprove={handleApprove}
                busyApproval={busyAction}
              />
            </div>
          </div>

          {/* Live Execution Status & Logs */}
          {execution && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                    <GitBranch className="h-4 w-4 text-emerald-400" />
                    Server Execution · {execution.status}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {execution.completedNodes}/{execution.totalNodes} nodes · {execution.durationMs}
                    ms · {execution.tokensUsed} tokens · ${execution.costUsd.toFixed(4)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {['PENDING', 'RUNNING'].includes(execution.status) && (
                    <button
                      type="button"
                      onClick={handleCancel}
                      disabled={busyAction}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-200 hover:bg-rose-500/20"
                    >
                      <Square className="h-3.5 w-3.5" /> Cancel
                    </button>
                  )}
                  {['FAILED', 'CANCELLED'].includes(execution.status) && (
                    <button
                      type="button"
                      onClick={handleRetry}
                      disabled={busyAction}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-200 hover:bg-amber-500/20"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Retry
                    </button>
                  )}
                  <Link
                    href={`/workflows/execution?executionId=${encodeURIComponent(execution.id)}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1.5 text-xs text-cyan-200 hover:bg-cyan-500/20"
                  >
                    Inspect Full Execution <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>

              {execution.status === 'PAUSED_APPROVAL' && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                  <span className="text-xs text-amber-200">
                    Execution paused at approval node ({execution.pausedNodeId}). Approve or reject to resume.
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => handleApprove('approve', 'Approved from Orchestrator')}
                      className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white"
                    >
                      Approve & Continue
                    </button>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => handleApprove('reject', 'Rejected from Orchestrator')}
                      className="rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              )}

              <div className="max-h-52 space-y-1.5 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-slate-300">
                {execution.logs.length === 0 ? (
                  <div className="flex items-center gap-2 text-slate-400">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Waiting for execution logs...
                  </div>
                ) : (
                  execution.logs.map((log) => (
                    <div key={log.id}>
                      <span className="text-slate-500">
                        [{new Date(log.createdAt).toLocaleTimeString()}]
                      </span>{' '}
                      <span className="text-cyan-400">[{log.event}]</span>{' '}
                      <span>{log.message}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Side Panel: Input & Node Details */}
        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
              <Layers className="h-4 w-4 text-cyan-400" /> Execution Input JSON
            </h3>
            <textarea
              rows={5}
              value={runInputText}
              onChange={(e) => setRunInputText(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-200 outline-none focus:border-cyan-500"
            />
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <h3 className="mb-2 text-sm font-semibold text-white">Selected Node Details</h3>
            {selectedNode ? (
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Label</span>
                  <span className="font-medium text-white">{selectedNode.label}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Kind</span>
                  <span className="uppercase text-cyan-300">{selectedNode.kind}</span>
                </div>
                {execByNode.get(selectedNode.id)?.output !== undefined &&
                  execByNode.get(selectedNode.id)?.output !== null && (
                  <div className="pt-2">
                    <p className="mb-1 text-slate-400">Latest Server Output:</p>
                    <pre className="max-h-56 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-2.5 font-mono text-[11px] text-emerald-200">
                      {JSON.stringify(execByNode.get(selectedNode.id)?.output, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-400">Select a node to inspect configuration and output.</p>
            )}
          </div>
        </div>
      </div>
    </ModuleLayout>
  );
}
