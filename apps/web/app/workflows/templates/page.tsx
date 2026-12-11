'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { createWorkflow } from '@/services/workflow.service';
import { WORKFLOW_BLUEPRINTS, type WorkflowBlueprint } from '@/lib/workflow-schemas';
import { AlertCircle, Play, Search } from 'lucide-react';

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

export default function WorkflowTemplatesPage() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [creatingId, setCreatingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = WORKFLOW_BLUEPRINTS.filter(
    (t) =>
      t.title.toLowerCase().includes(search.toLowerCase()) ||
      t.description.toLowerCase().includes(search.toLowerCase()) ||
      t.category.toLowerCase().includes(search.toLowerCase()),
  );

  const handleInstantiate = async (tpl: WorkflowBlueprint) => {
    setCreatingId(tpl.id);
    setError(null);
    try {
      const created = await createWorkflow({
        name: tpl.title,
        description: tpl.description,
        status: 'ACTIVE',
        nodes: tpl.nodes,
        edges: tpl.edges,
        inputSchema: tpl.inputSchema,
        outputSchema: tpl.outputSchema,
        changelog: `Instantiated from blueprint "${tpl.title}"`,
      });
      router.push(`/workflows/editor?id=${encodeURIComponent(created.id)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to instantiate blueprint');
    } finally {
      setCreatingId(null);
    }
  };

  return (
    <ModuleLayout
      title="Workflow DAG Templates"
      subtitle="Instantiate real PostgreSQL-persisted multi-agent DAG blueprints with schemas and approval gates"
      subnav={workflowsSubnav}
      actions={
        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search blueprints..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>
      }
    >
      <div className="space-y-6">
        {error && (
          <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((tpl) => (
            <div
              key={tpl.id}
              className="p-6 rounded-2xl bg-slate-900/60 border border-slate-800/80 hover:border-slate-700 transition-all flex flex-col justify-between group"
            >
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-indigo-400 bg-indigo-500/10 px-2 py-0.5 rounded border border-indigo-500/20">
                    {tpl.category}
                  </span>
                  <span className="text-xs text-slate-400 font-mono">{tpl.nodes.length} Nodes</span>
                </div>

                <h3 className="text-base font-bold text-white group-hover:text-indigo-300 transition-colors mb-2">
                  {tpl.title}
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed mb-4">{tpl.description}</p>

                <div className="space-y-1.5 mb-4">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Capabilities
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {tpl.agents.map((a) => (
                      <span
                        key={a}
                        className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700"
                      >
                        {a}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800/80">
                <button
                  type="button"
                  disabled={creatingId === tpl.id}
                  onClick={() => void handleInstantiate(tpl)}
                  className="w-full py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-all shadow text-center flex items-center justify-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  {creatingId === tpl.id ? 'Creating...' : 'Instantiate Blueprint'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </ModuleLayout>
  );
}
