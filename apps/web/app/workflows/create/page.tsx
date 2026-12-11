'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { generateWorkflow } from '@/lib/ai-client';
import { createWorkflow } from '@/services/workflow.service';
import { WORKFLOW_BLUEPRINTS, type DagEdge, type DagNode, type WorkflowFieldSchema } from '@/lib/workflow-schemas';
import {
  AlertCircle,
  ArrowLeft,
  Layers,
  Play,
  Sparkles,
  Zap,
} from 'lucide-react';

const workflowsSubnav = [
  { label: 'Workflows Hub', href: '/workflows' },
  { label: 'New Workflow', href: '/workflows/create' },
  { label: 'DAG Editor', href: '/workflows/editor' },
  { label: 'Templates', href: '/workflows/templates' },
  { label: 'Live Execution', href: '/workflows/execution' },
  { label: 'Run History', href: '/workflows/history' },
  { label: 'Scheduler', href: '/workflows/scheduler' },
  { label: 'Analytics', href: '/workflows/analytics' },
];

export default function CreateWorkflowPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [creationMode, setCreationMode] = useState<'scratch' | 'ai' | 'template'>('scratch');
  const [aiGoal, setAiGoal] = useState(
    'Research customer churn metrics, analyze root causes with an AI agent, validate the output schema, and require approval before dispatching summary.',
  );
  const [selectedBlueprintId, setSelectedBlueprintId] = useState(WORKFLOW_BLUEPRINTS[0].id);
  const [inputSchemaJson, setInputSchemaJson] = useState(
    JSON.stringify(
      {
        type: 'object',
        required: ['topic'],
        properties: { topic: { type: 'string', minLength: 3 } },
      },
      null,
      2,
    ),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      let inputSchema: WorkflowFieldSchema | null = null;
      if (inputSchemaJson.trim()) {
        inputSchema = JSON.parse(inputSchemaJson) as WorkflowFieldSchema;
      }

      if (creationMode === 'template') {
        const bp =
          WORKFLOW_BLUEPRINTS.find((b) => b.id === selectedBlueprintId) ?? WORKFLOW_BLUEPRINTS[0];
        const created = await createWorkflow({
          name: name.trim() || bp.title,
          description: desc.trim() || bp.description,
          status: 'ACTIVE',
          nodes: bp.nodes,
          edges: bp.edges,
          inputSchema: bp.inputSchema,
          outputSchema: bp.outputSchema,
          changelog: `Created from blueprint "${bp.title}"`,
        });
        router.push(`/workflows/editor?id=${encodeURIComponent(created.id)}`);
        return;
      }

      if (creationMode === 'ai') {
        const res = await generateWorkflow({
          goal: aiGoal.trim(),
          available_agents: ['researcher', 'analyst', 'validator', 'summarizer'],
          available_tools: ['search', 'document_rag', 'validation', 'approval'],
          max_nodes: 8,
          model: 'auto',
        });
        const nodes: DagNode[] = res.workflow.nodes.map((n, idx) => ({
          id: n.id,
          kind: (n.kind as DagNode['kind']) || 'agent',
          label: n.label,
          config: { ...(n.config ?? {}), description: n.description },
          position: n.position ?? { x: idx, y: 0 },
        }));
        const edges: DagEdge[] = res.workflow.edges;
        const created = await createWorkflow({
          name: name.trim() || res.workflow.name,
          description: desc.trim() || res.workflow.description,
          status: 'ACTIVE',
          nodes,
          edges,
          inputSchema,
          changelog: 'Synthesized by AI workflow generator',
        });
        router.push(`/workflows/editor?id=${encodeURIComponent(created.id)}`);
        return;
      }

      // Scratch starter DAG: Trigger -> Search -> Agent -> Validation
      const starterNodes: DagNode[] = [
        {
          id: 'n_trigger',
          kind: 'trigger',
          label: 'Workflow Input Trigger',
          config: { description: 'Validates initial workflow input payload.' },
          position: { x: 0, y: 0 },
        },
        {
          id: 'n_agent',
          kind: 'agent',
          label: 'Primary AI Worker',
          config: {
            description: 'Executes core reasoning task on {{input.topic}}.',
            agentType: 'research',
            model: 'auto',
            prompt: 'Analyze {{input.topic}} and produce a clear structured summary.',
            retryCount: 1,
            timeoutMs: 30000,
          },
          position: { x: 1, y: 0 },
        },
        {
          id: 'n_validate',
          kind: 'validation',
          label: 'Output Schema Validator',
          config: {
            description: 'Ensures summary field is non-empty.',
            requiredFields: ['summary'],
            failOnInvalid: true,
          },
          position: { x: 2, y: 0 },
        },
      ];
      const starterEdges: DagEdge[] = [
        { id: 'e1', source: 'n_trigger', target: 'n_agent', label: 'Dispatch' },
        { id: 'e2', source: 'n_agent', target: 'n_validate', label: 'Validate' },
      ];

      const created = await createWorkflow({
        name: name.trim() || 'New Automation Pipeline',
        description: desc.trim() || 'Custom server-executed DAG workflow',
        status: 'DRAFT',
        nodes: starterNodes,
        edges: starterEdges,
        inputSchema,
        changelog: 'Initial draft workflow',
      });
      router.push(`/workflows/editor?id=${encodeURIComponent(created.id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create workflow');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModuleLayout
      title="Create New Workflow DAG"
      subtitle="Persist a versioned DAG workflow with input/output schemas in PostgreSQL"
      subnav={workflowsSubnav}
      actions={
        <Link
          href="/workflows"
          className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 transition-all flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Workflows
        </Link>
      }
    >
      <form onSubmit={handleCreate} className="max-w-3xl space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => setCreationMode('scratch')}
            className={`p-5 rounded-2xl border text-left transition-all ${
              creationMode === 'scratch'
                ? 'bg-indigo-600/15 border-indigo-500/50 text-indigo-300 shadow-lg shadow-indigo-600/10'
                : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="w-5 h-5 text-violet-400 mb-2" />
            <div className="text-sm font-bold text-white mb-1">Custom DAG Builder</div>
            <p className="text-xs text-slate-400">Start with a validated Trigger → Agent → Validator pipeline.</p>
          </button>

          <button
            type="button"
            onClick={() => setCreationMode('template')}
            className={`p-5 rounded-2xl border text-left transition-all ${
              creationMode === 'template'
                ? 'bg-indigo-600/15 border-indigo-500/50 text-indigo-300 shadow-lg shadow-indigo-600/10'
                : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-5 h-5 text-emerald-400 mb-2" />
            <div className="text-sm font-bold text-white mb-1">Production Blueprint</div>
            <p className="text-xs text-slate-400">Parallel Search + RAG, branching &amp; human approval gate.</p>
          </button>

          <button
            type="button"
            onClick={() => setCreationMode('ai')}
            className={`p-5 rounded-2xl border text-left transition-all ${
              creationMode === 'ai'
                ? 'bg-indigo-600/15 border-indigo-500/50 text-indigo-300 shadow-lg shadow-indigo-600/10'
                : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Zap className="w-5 h-5 text-indigo-400 mb-2" />
            <div className="text-sm font-bold text-white mb-1">AI Prompt Generator</div>
            <p className="text-xs text-slate-400">Generate nodes &amp; edges from a goal and save cleanly.</p>
          </button>
        </div>

        <div className="p-6 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
          <h3 className="text-base font-bold text-white">Workflow Metadata &amp; Input Schema</h3>
          <div>
            <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-2">
              Workflow Name
            </label>
            <input
              type="text"
              required={creationMode === 'scratch'}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Research, RAG & Approval Pipeline"
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white focus:border-indigo-500 outline-none"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-2">
              Description
            </label>
            <input
              type="text"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="Summary of workflow behavior..."
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white focus:border-indigo-500 outline-none"
            />
          </div>

          {creationMode === 'template' && (
            <div>
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-2">
                Blueprint
              </label>
              <select
                value={selectedBlueprintId}
                onChange={(e) => setSelectedBlueprintId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white"
              >
                {WORKFLOW_BLUEPRINTS.map((bp) => (
                  <option key={bp.id} value={bp.id}>
                    {bp.title} ({bp.nodes.length} nodes)
                  </option>
                ))}
              </select>
            </div>
          )}

          {creationMode === 'ai' && (
            <div>
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-2">
                Natural Language Goal
              </label>
              <textarea
                required
                rows={4}
                value={aiGoal}
                onChange={(e) => setAiGoal(e.target.value)}
                className="w-full p-3 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white focus:border-indigo-500 outline-none resize-none"
              />
            </div>
          )}

          {creationMode !== 'template' && (
            <div>
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-2">
                Input JSON Schema
              </label>
              <textarea
                rows={5}
                value={inputSchemaJson}
                onChange={(e) => setInputSchemaJson(e.target.value)}
                className="w-full p-3 bg-slate-950 border border-slate-800 rounded-xl font-mono text-xs text-emerald-300 outline-none"
              />
            </div>
          )}
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="w-full py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm transition-all shadow-lg shadow-indigo-600/25 flex items-center justify-center gap-2"
        >
          <Play className="w-4 h-4 fill-white" />
          {saving ? 'Creating & Persisting DAG...' : 'Create Workflow & Open Editor'}
        </button>
      </form>
    </ModuleLayout>
  );
}
