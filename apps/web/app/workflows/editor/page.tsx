'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import ModuleLayout from '@/components/layout/ModuleLayout';
import WorkflowVerticalTimeline from '@/components/workflows/WorkflowVerticalTimeline';
import {
  WORKFLOW_BLUEPRINTS,
  validateWorkflowDag,
  type DagEdge,
  type DagNode,
  type DagNodeKind,
  type DagValidationResult,
  type WorkflowFieldSchema,
} from '@/lib/workflow-schemas';
import {
  createWorkflow,
  executeWorkflow,
  getWorkflow,
  listWorkflows,
  restoreWorkflowVersion,
  updateWorkflow,
  validateWorkflowGraph,
  type SavedWorkflow,
} from '@/services/workflow.service';
import {
  AlertCircle,
  CheckCircle2,
  GitBranch,
  History,
  Layers,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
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

const NODE_KIND_OPTIONS: Array<{ value: DagNodeKind; label: string; color: string }> = [
  { value: 'trigger', label: 'Trigger', color: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  { value: 'agent', label: 'AI Agent', color: 'border-violet-500/40 bg-violet-500/10 text-violet-300' },
  { value: 'search', label: 'Web/Workspace Search', color: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300' },
  { value: 'document', label: 'Document RAG', color: 'border-sky-500/40 bg-sky-500/10 text-sky-300' },
  { value: 'condition', label: 'Condition Branch', color: 'border-fuchsia-500/40 bg-fuchsia-500/10 text-fuchsia-300' },
  { value: 'validation', label: 'Schema/Field Validation', color: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' },
  { value: 'approval', label: 'Human Approval', color: 'border-orange-500/40 bg-orange-500/10 text-orange-300' },
  { value: 'action', label: 'Action / Transform', color: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300' },
  { value: 'n8n', label: 'n8n Bridge (Optional)', color: 'border-pink-500/40 bg-pink-500/10 text-pink-300' },
];

function kindStyle(kind: string) {
  return (
    NODE_KIND_OPTIONS.find((k) => k.value === kind)?.color ??
    'border-slate-700 bg-slate-800/70 text-slate-300'
  );
}

function defaultNodeConfig(kind: DagNodeKind): DagNode['config'] {
  const base = { retryCount: 1, retryBackoffMs: 500, timeoutMs: 30000, onError: 'fail' as const };
  switch (kind) {
    case 'agent':
      return {
        ...base,
        agentType: 'researcher',
        model: 'auto',
        prompt: 'Analyze {{input.topic}} and synthesize structured insights.',
      };
    case 'search':
      return { ...base, query: '{{input.topic}}', searchMode: 'all', topK: 5 };
    case 'document':
      return { ...base, query: '{{input.topic}}', topK: 5 };
    case 'condition':
      return { ...base, expression: 'input.requireApproval == true' };
    case 'validation':
      return { ...base, requiredFields: ['summary'], failOnInvalid: true };
    case 'approval':
      return {
        ...base,
        approvalPrompt: 'Review upstream outputs and approve continuation.',
        approverRoles: ['ADMIN', 'MEMBER'],
      };
    case 'n8n':
      return { ...base, required: false, onError: 'continue', prompt: 'Trigger optional automation.' };
    default:
      return base;
  }
}

function WorkflowEditorContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const workflowIdParam = searchParams.get('id');

  const [savedList, setSavedList] = useState<SavedWorkflow[]>([]);
  const [workflow, setWorkflow] = useState<SavedWorkflow | null>(null);
  const [name, setName] = useState('Untitled Adaptive DAG');
  const [description, setDescription] = useState(
    'Server-side multi-agent workflow with parallel waves, branching, and validation.',
  );
  const [status, setStatus] = useState<'ACTIVE' | 'DRAFT' | 'INACTIVE'>('ACTIVE');
  const [changelog, setChangelog] = useState('Updated DAG pipeline');
  const [nodes, setNodes] = useState<DagNode[]>(WORKFLOW_BLUEPRINTS[0].nodes);
  const [edges, setEdges] = useState<DagEdge[]>(WORKFLOW_BLUEPRINTS[0].edges);
  const [inputSchemaText, setInputSchemaText] = useState(
    JSON.stringify(WORKFLOW_BLUEPRINTS[0].inputSchema ?? {}, null, 2),
  );
  const [outputSchemaText, setOutputSchemaText] = useState(
    JSON.stringify(WORKFLOW_BLUEPRINTS[0].outputSchema ?? {}, null, 2),
  );
  const [runInputText, setRunInputText] = useState(
    JSON.stringify({ topic: 'Low-cost smart irrigation for small farmers', requireApproval: false }, null, 2),
  );

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    WORKFLOW_BLUEPRINTS[0].nodes[0]?.id ?? null,
  );
  const [newEdgeSource, setNewEdgeSource] = useState('');
  const [newEdgeTarget, setNewEdgeTarget] = useState('');
  const [newEdgeCondition, setNewEdgeCondition] = useState('');

  const [serverValidation, setServerValidation] = useState<DagValidationResult | null>(null);
  const [activeTab, setActiveTab] = useState<'inspector' | 'edges' | 'schemas' | 'versions'>('inspector');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const localValidation = useMemo(() => validateWorkflowDag(nodes, edges), [nodes, edges]);
  const validation = serverValidation ?? localValidation;

  const loadEditor = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listWorkflows().catch(() => []);
      setSavedList(list);

      const targetId = workflowIdParam || list[0]?.id || null;
      if (targetId && workflowIdParam) {
        const wf = await getWorkflow(targetId);
        setWorkflow(wf);
        setName(wf.name);
        setDescription(wf.description ?? '');
        setStatus(wf.status);
        setNodes(wf.nodes);
        setEdges(wf.edges);
        setInputSchemaText(wf.inputSchema ? JSON.stringify(wf.inputSchema, null, 2) : '');
        setOutputSchemaText(wf.outputSchema ? JSON.stringify(wf.outputSchema, null, 2) : '');
        setSelectedNodeId(wf.nodes[0]?.id ?? null);
        setServerValidation(wf.dagValidation ?? null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load workflow');
    } finally {
      setLoading(false);
    }
  }, [workflowIdParam]);

  useEffect(() => {
    void loadEditor();
  }, [loadEditor]);

  useEffect(() => {
    if (nodes.length >= 2) {
      if (!newEdgeSource) setNewEdgeSource(nodes[0].id);
      if (!newEdgeTarget) setNewEdgeTarget(nodes[1].id);
    }
  }, [nodes, newEdgeSource, newEdgeTarget]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId],
  );

  const parseSchemas = (): {
    inputSchema: WorkflowFieldSchema | null;
    outputSchema: WorkflowFieldSchema | null;
  } => {
    const inputSchema = inputSchemaText.trim()
      ? (JSON.parse(inputSchemaText) as WorkflowFieldSchema)
      : null;
    const outputSchema = outputSchemaText.trim()
      ? (JSON.parse(outputSchemaText) as WorkflowFieldSchema)
      : null;
    return { inputSchema, outputSchema };
  };

  const handleValidate = async () => {
    setValidating(true);
    setError(null);
    setNotice(null);
    try {
      const { inputSchema } = parseSchemas();
      const sampleInput = runInputText.trim() ? JSON.parse(runInputText) : {};
      const result = await validateWorkflowGraph({ nodes, edges, inputSchema, sampleInput });
      setServerValidation(result);
      if (!result.valid) {
        setError(`DAG validation failed: ${result.errors.join('; ')}`);
      } else if (!result.inputValidation.valid) {
        setError(`Sample input schema error: ${result.inputValidation.errors.join('; ')}`);
      } else {
        setNotice(`DAG valid across ${result.waves.length} wave(s). Sample input matches schema.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Validation failed');
    } finally {
      setValidating(false);
    }
  };

  const handleSave = async (): Promise<SavedWorkflow | null> => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const { inputSchema, outputSchema } = parseSchemas();
      if (workflow) {
        const updated = await updateWorkflow(workflow.id, {
          name: name.trim(),
          description: description.trim(),
          status,
          nodes,
          edges,
          inputSchema,
          outputSchema,
          changelog: changelog.trim() || 'Edited workflow DAG',
        });
        const reloaded = await getWorkflow(updated.id);
        setWorkflow(reloaded);
        setServerValidation(reloaded.dagValidation ?? null);
        setNotice(`Saved v${reloaded.version} of "${reloaded.name}".`);
        return reloaded;
      } else {
        const created = await createWorkflow({
          name: name.trim() || 'New Workflow',
          description: description.trim(),
          status,
          nodes,
          edges,
          inputSchema,
          outputSchema,
          changelog: 'Initial workflow creation',
        });
        setNotice(`Created "${created.name}" (v${created.version}).`);
        router.replace(`/workflows/editor?id=${encodeURIComponent(created.id)}`);
        return created;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save workflow');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleExecute = async () => {
    setRunning(true);
    setError(null);
    try {
      const saved = await handleSave();
      if (!saved) return;
      const inputPayload = runInputText.trim()
        ? (JSON.parse(runInputText) as Record<string, unknown>)
        : {};
      const exec = await executeWorkflow(saved.id, {
        input: inputPayload,
        triggerType: 'MANUAL',
        wait: false,
      });
      router.push(`/workflows/execution?executionId=${encodeURIComponent(exec.id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Execution failed to start');
    } finally {
      setRunning(false);
    }
  };

  const handleRestoreVersion = async (version: number) => {
    if (!workflow) return;
    setSaving(true);
    setError(null);
    try {
      await restoreWorkflowVersion(workflow.id, version);
      const reloaded = await getWorkflow(workflow.id);
      setWorkflow(reloaded);
      setName(reloaded.name);
      setDescription(reloaded.description ?? '');
      setNodes(reloaded.nodes);
      setEdges(reloaded.edges);
      setNotice(`Restored snapshot from v${version} as v${reloaded.version}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed');
    } finally {
      setSaving(false);
    }
  };

  const addNode = (kind: DagNodeKind) => {
    const id = `n_${Date.now().toString(36).slice(-4)}_${nodes.length + 1}`;
    const newNode: DagNode = {
      id,
      kind,
      label: `${NODE_KIND_OPTIONS.find((k) => k.value === kind)?.label ?? kind} ${nodes.length + 1}`,
      config: defaultNodeConfig(kind),
      position: { x: nodes.length, y: 0 },
    };
    setNodes((prev) => [...prev, newNode]);
    if (selectedNodeId) {
      setEdges((prev) => [
        ...prev,
        { id: `e_${Date.now().toString(36).slice(-5)}`, source: selectedNodeId, target: id },
      ]);
    }
    setSelectedNodeId(id);
    setServerValidation(null);
  };

  const updateSelectedNode = (patch: Partial<DagNode>) => {
    if (!selectedNodeId) return;
    setNodes((prev) => prev.map((n) => (n.id === selectedNodeId ? { ...n, ...patch } : n)));
    setServerValidation(null);
  };

  const updateSelectedConfig = (patch: Record<string, unknown>) => {
    if (!selectedNodeId) return;
    setNodes((prev) =>
      prev.map((n) =>
        n.id === selectedNodeId ? { ...n, config: { ...n.config, ...patch } } : n,
      ),
    );
  };

  const deleteNode = (id: string) => {
    setNodes((prev) => prev.filter((n) => n.id !== id));
    setEdges((prev) => prev.filter((e) => e.source !== id && e.target !== id));
    if (selectedNodeId === id) {
      setSelectedNodeId(nodes.find((n) => n.id !== id)?.id ?? null);
    }
    setServerValidation(null);
  };

  const addEdge = () => {
    if (!newEdgeSource || !newEdgeTarget || newEdgeSource === newEdgeTarget) return;
    setEdges((prev) => [
      ...prev,
      {
        id: `e_${Date.now().toString(36)}`,
        source: newEdgeSource,
        target: newEdgeTarget,
        label: newEdgeCondition ? `if ${newEdgeCondition}` : undefined,
        condition: newEdgeCondition.trim() || undefined,
      },
    ]);
    setNewEdgeCondition('');
    setServerValidation(null);
  };

  const removeEdge = (edgeId: string) => {
    setEdges((prev) => prev.filter((e) => e.id !== edgeId));
    setServerValidation(null);
  };

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  return (
    <ModuleLayout
      title={workflow ? `DAG Editor · ${workflow.name}` : 'Visual DAG Workflow Editor'}
      subtitle="Build sequential, parallel, conditional, RAG, search, approval, and versioned workflows executed on the backend."
      badge={workflow ? `v${workflow.version}` : 'Draft'}
      subnav={workflowsSubnav}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleValidate}
            disabled={validating}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4 text-cyan-400" />
            {validating ? 'Validating...' : 'Validate DAG'}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : workflow ? `Save v${workflow.version + 1}` : 'Save Workflow'}
          </button>
          <button
            type="button"
            onClick={handleExecute}
            disabled={running || !validation.valid}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            {running ? 'Starting...' : 'Execute on Server'}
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

      {/* Workflow Selector & Metadata Header */}
      <div className="mb-5 grid grid-cols-1 gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Workflow Name
          </label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-cyan-500"
            placeholder="Workflow title"
          />
        </div>
        <div className="lg:col-span-4">
          <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Description / Purpose
          </label>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-cyan-500"
            placeholder="What this DAG automates"
          />
        </div>
        <div className="lg:col-span-2">
          <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Status
          </label>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as 'ACTIVE' | 'DRAFT' | 'INACTIVE')}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-cyan-500"
          >
            <option value="ACTIVE">ACTIVE</option>
            <option value="DRAFT">DRAFT</option>
            <option value="INACTIVE">INACTIVE</option>
          </select>
        </div>
        <div className="lg:col-span-2">
          <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Switch Saved Workflow
          </label>
          <select
            value={workflow?.id ?? ''}
            onChange={(e) => {
              if (e.target.value) {
                router.push(`/workflows/editor?id=${encodeURIComponent(e.target.value)}`);
              } else {
                setWorkflow(null);
                router.push('/workflows/editor');
              }
            }}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-cyan-500"
          >
            <option value="">+ New Unsaved Draft</option>
            {savedList.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} (v{item.version})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Add Node Palette */}
      <div className="mb-5 rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Add Node to DAG
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
              validation.valid
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
            }`}
          >
            <GitBranch className="h-3.5 w-3.5" />
            {validation.valid
              ? `Valid DAG · ${validation.waves.length} Wave(s) · ${nodes.length} Nodes · ${edges.length} Edges`
              : `${validation.errors.length} Cycle/Graph Error(s)`}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {NODE_KIND_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => addNode(opt.value)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition hover:opacity-90 ${opt.color}`}
            >
              <Plus className="h-3.5 w-3.5" />
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/40 p-12 text-sm text-slate-400">
          <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> Loading workflow DAG...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          {/* Graph View: Waves Grid on Desktop + Vertical Timeline on Mobile */}
          <div className="xl:col-span-7 space-y-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Layers className="h-4 w-4 text-cyan-400" />
                  Topological Execution Waves
                </h2>
                {workflow && (
                  <Link
                    href={`/workflows/${workflow.id}`}
                    className="text-xs text-cyan-400 hover:underline"
                  >
                    Open Detail View
                  </Link>
                )}
              </div>

              {/* Desktop / Tablet Topological Wave Graph */}
              <div className="hidden md:block space-y-4">
                {validation.waves.length > 0 ? (
                  validation.waves.map((waveIds, wIdx) => (
                    <div
                      key={wIdx}
                      className="rounded-xl border border-slate-800 bg-slate-950/60 p-3"
                    >
                      <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        <span>Wave {wIdx + 1}</span>
                        <span>
                          {waveIds.length > 1
                            ? `${waveIds.length} parallel branches`
                            : 'Sequential step'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {waveIds.map((nid) => {
                          const node = nodeMap.get(nid);
                          if (!node) return null;
                          const isSelected = node.id === selectedNodeId;
                          const outgoing = edges.filter((e) => e.source === node.id);
                          return (
                            <div
                              key={node.id}
                              onClick={() => setSelectedNodeId(node.id)}
                              className={`cursor-pointer rounded-xl border p-3 transition ${
                                isSelected
                                  ? 'border-cyan-400 bg-cyan-950/30 ring-1 ring-cyan-500/40'
                                  : 'border-slate-800 bg-slate-900/90 hover:border-slate-700'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <span
                                    className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase ${kindStyle(
                                      node.kind,
                                    )}`}
                                  >
                                    {node.kind}
                                  </span>
                                  <p className="mt-1.5 text-sm font-semibold text-white">
                                    {node.label}
                                  </p>
                                  <p className="text-[11px] text-slate-400">id: {node.id}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    deleteNode(node.id);
                                  }}
                                  className="rounded-lg p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400"
                                  title="Delete node"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              {outgoing.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1">
                                  {outgoing.map((e) => (
                                    <span
                                      key={e.id}
                                      className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300"
                                    >
                                      → {nodeMap.get(e.target)?.label ?? e.target}
                                      {e.condition ? ` (${e.condition})` : ''}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-slate-400">Add nodes above to build your DAG.</p>
                )}
              </div>

              {/* Mobile Vertical Step Representation */}
              <div className="md:hidden">
                <WorkflowVerticalTimeline
                  nodes={nodes}
                  edges={edges}
                  selectedNodeId={selectedNodeId}
                  onSelectNode={(n) => {
                    setSelectedNodeId(n.id);
                    setActiveTab('inspector');
                  }}
                />
              </div>
            </div>

            {/* Run Payload Tester */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                Execution Input JSON (validated against inputSchema on run)
              </label>
              <textarea
                rows={4}
                value={runInputText}
                onChange={(e) => setRunInputText(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-200 outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          {/* Right Panel: Node Inspector / Edges / Schemas / Versions */}
          <div className="xl:col-span-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-4 flex flex-wrap gap-1.5 border-b border-slate-800 pb-3">
              {(['inspector', 'edges', 'schemas', 'versions'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition ${
                    activeTab === tab
                      ? 'bg-cyan-500/20 text-cyan-300'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  {tab}
                  {tab === 'versions' && workflow?.versions
                    ? ` (${workflow.versions.length})`
                    : ''}
                </button>
              ))}
            </div>

            {activeTab === 'inspector' && selectedNode && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-slate-400">Node ID: {selectedNode.id}</span>
                  <button
                    type="button"
                    onClick={() => deleteNode(selectedNode.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-3 w-3" /> Delete Node
                  </button>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-400">Label</label>
                  <input
                    value={selectedNode.label}
                    onChange={(e) => updateSelectedNode({ label: e.target.value })}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-400">Node Kind</label>
                  <select
                    value={selectedNode.kind}
                    onChange={(e) =>
                      updateSelectedNode({ kind: e.target.value as DagNodeKind })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    {NODE_KIND_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedNode.kind === 'agent' && (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-xs text-slate-400">Agent Role</label>
                        <input
                          value={String(selectedNode.config.agentType ?? 'researcher')}
                          onChange={(e) => updateSelectedConfig({ agentType: e.target.value })}
                          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-slate-400">Model</label>
                        <input
                          value={String(selectedNode.config.model ?? 'auto')}
                          onChange={(e) => updateSelectedConfig({ model: e.target.value })}
                          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-slate-400">
                        Prompt Template (supports {`{{input.*}}`} and {`{{nodes.*.field}}`})
                      </label>
                      <textarea
                        rows={4}
                        value={String(selectedNode.config.prompt ?? '')}
                        onChange={(e) => updateSelectedConfig({ prompt: e.target.value })}
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 p-2.5 text-xs text-white"
                      />
                    </div>
                  </>
                )}

                {(selectedNode.kind === 'search' || selectedNode.kind === 'document') && (
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <label className="mb-1 block text-xs text-slate-400">Query Template</label>
                      <input
                        value={String(selectedNode.config.query ?? '{{input.topic}}')}
                        onChange={(e) => updateSelectedConfig({ query: e.target.value })}
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-slate-400">Top K</label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={Number(selectedNode.config.topK ?? 5)}
                        onChange={(e) =>
                          updateSelectedConfig({ topK: Number(e.target.value) || 5 })
                        }
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                      />
                    </div>
                  </div>
                )}

                {selectedNode.kind === 'condition' && (
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">
                      Condition Expression (e.g. input.requireApproval == true)
                    </label>
                    <input
                      value={String(selectedNode.config.expression ?? '')}
                      onChange={(e) => updateSelectedConfig({ expression: e.target.value })}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
                    />
                  </div>
                )}

                {selectedNode.kind === 'validation' && (
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">
                      Required Upstream Fields (comma-separated)
                    </label>
                    <input
                      value={
                        Array.isArray(selectedNode.config.requiredFields)
                          ? selectedNode.config.requiredFields.join(', ')
                          : ''
                      }
                      onChange={(e) =>
                        updateSelectedConfig({
                          requiredFields: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                    />
                  </div>
                )}

                {selectedNode.kind === 'approval' && (
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">Approval Prompt</label>
                    <textarea
                      rows={2}
                      value={String(selectedNode.config.approvalPrompt ?? '')}
                      onChange={(e) => updateSelectedConfig({ approvalPrompt: e.target.value })}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 p-2.5 text-xs text-white"
                    />
                  </div>
                )}

                {(selectedNode.kind === 'action' || selectedNode.kind === 'webhook' || selectedNode.kind === 'n8n') && (
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">
                      Webhook / n8n Endpoint (optional)
                    </label>
                    <input
                      value={String(selectedNode.config.webhookUrl ?? '')}
                      onChange={(e) => updateSelectedConfig({ webhookUrl: e.target.value })}
                      placeholder="https://... or leave empty for transform output"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                    />
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 border-t border-slate-800 pt-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Retries</label>
                    <input
                      type="number"
                      min={0}
                      max={5}
                      value={Number(selectedNode.config.retryCount ?? 1)}
                      onChange={(e) =>
                        updateSelectedConfig({ retryCount: Math.max(0, Number(e.target.value)) })
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Timeout (ms)</label>
                    <input
                      type="number"
                      min={500}
                      step={500}
                      value={Number(selectedNode.config.timeoutMs ?? 30000)}
                      onChange={(e) =>
                        updateSelectedConfig({
                          timeoutMs: Math.max(500, Number(e.target.value) || 30000),
                        })
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">On Failure</label>
                    <select
                      value={String(selectedNode.config.onError ?? 'fail')}
                      onChange={(e) => updateSelectedConfig({ onError: e.target.value })}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                    >
                      <option value="fail">Fail</option>
                      <option value="continue">Continue</option>
                      <option value="fallback">Fallback Output</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'edges' && (
              <div className="space-y-4">
                <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                  <p className="text-xs font-semibold text-slate-300">Connect Nodes</p>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={newEdgeSource}
                      onChange={(e) => setNewEdgeSource(e.target.value)}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white"
                    >
                      {nodes.map((n) => (
                        <option key={n.id} value={n.id}>
                          From: {n.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={newEdgeTarget}
                      onChange={(e) => setNewEdgeTarget(e.target.value)}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white"
                    >
                      {nodes.map((n) => (
                        <option key={n.id} value={n.id}>
                          To: {n.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={newEdgeCondition}
                      onChange={(e) => setNewEdgeCondition(e.target.value)}
                      placeholder="Optional branch condition (e.g. true, false)"
                      className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={addEdge}
                      className="rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-500"
                    >
                      Add Edge
                    </button>
                  </div>
                </div>

                <div className="max-h-72 space-y-2 overflow-y-auto">
                  {edges.map((edge) => (
                    <div
                      key={edge.id}
                      className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-medium text-white">
                          {nodeMap.get(edge.source)?.label ?? edge.source}
                        </span>
                        <span className="mx-2 text-cyan-400">→</span>
                        <span className="font-medium text-white">
                          {nodeMap.get(edge.target)?.label ?? edge.target}
                        </span>
                        {edge.condition && (
                          <span className="ml-2 rounded bg-fuchsia-500/15 px-1.5 py-0.5 text-[10px] text-fuchsia-300">
                            if {edge.condition}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeEdge(edge.id)}
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'schemas' && (
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Input Schema (JSON)
                  </label>
                  <textarea
                    rows={6}
                    value={inputSchemaText}
                    onChange={(e) => setInputSchemaText(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 p-2.5 font-mono text-xs text-slate-200"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Output Schema (JSON)
                  </label>
                  <textarea
                    rows={6}
                    value={outputSchemaText}
                    onChange={(e) => setOutputSchemaText(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 p-2.5 font-mono text-xs text-slate-200"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Version Changelog Note
                  </label>
                  <input
                    value={changelog}
                    onChange={(e) => setChangelog(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>
            )}

            {activeTab === 'versions' && (
              <div className="space-y-2.5">
                {!workflow?.versions?.length ? (
                  <p className="text-xs text-slate-400">
                    Save this workflow to start tracking immutable DAG versions.
                  </p>
                ) : (
                  workflow.versions.map((ver) => (
                    <div
                      key={ver.id}
                      className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-white">
                          <History className="mr-1 inline h-3.5 w-3.5 text-cyan-400" />
                          v{ver.version} · {ver.nodes.length} nodes
                        </p>
                        <p className="text-slate-400">{ver.changelog ?? 'Snapshot saved'}</p>
                      </div>
                      {ver.version !== workflow.version && (
                        <button
                          type="button"
                          onClick={() => handleRestoreVersion(ver.version)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-slate-200 hover:bg-slate-800"
                        >
                          <RotateCcw className="h-3 w-3" /> Restore
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </ModuleLayout>
  );
}

export default function WorkflowEditorPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-400">Loading editor...</div>}>
      <WorkflowEditorContent />
    </Suspense>
  );
}
