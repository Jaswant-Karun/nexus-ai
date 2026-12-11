'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { listAwseExecutions, type AwseExecutionSummary } from '@/services/orchestration.service';
import { createProject } from '@/services/project-report.service';
import { AlertCircle, ArrowLeft, FolderKanban, Save, Sparkles } from 'lucide-react';

const projectsSubnav = [
  { label: 'All Projects', href: '/projects' },
  { label: 'New Project', href: '/projects/create' },
  { label: 'Tasks', href: '/projects/tasks' },
  { label: 'Kanban Board', href: '/projects/kanban' },
  { label: 'Timeline', href: '/projects/timeline' },
  { label: 'Team Members', href: '/projects/team' },
  { label: 'Project Files', href: '/projects/files' },
  { label: 'Project Reports', href: '/projects/reports' },
  { label: 'Settings', href: '/projects/settings' },
];

function CreateProjectContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState('Active');
  const [tagsText, setTagsText] = useState('ai, engineering');
  const [dueDate, setDueDate] = useState('');
  const [implementationSteps, setImplementationSteps] = useState<string[]>([]);
  const [awseExecutionId, setAwseExecutionId] = useState('');
  const [awsePayload, setAwsePayload] = useState<unknown>(null);
  const [awseRuns, setAwseRuns] = useState<AwseExecutionSummary[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listAwseExecutions(12)
      .then(setAwseRuns)
      .catch(() => setAwseRuns([]));

    const awseIdParam = searchParams.get('awseExecutionId');
    if (awseIdParam) {
      setAwseExecutionId(awseIdParam);
    }

    if (searchParams.get('source') === 'orchestration') {
      const stored = window.localStorage.getItem('nexus_solution_report');
      if (stored) {
        try {
          const report = JSON.parse(stored) as {
            execution_id?: string;
            title?: string;
            summary?: string;
            recommendation?: string;
            implementation_steps?: string[];
          };
          setName(report.title ?? 'NEXUS Solution Project');
          setImplementationSteps(report.implementation_steps ?? []);
          if (report.execution_id) setAwseExecutionId(report.execution_id);
          setAwsePayload({ report, execution: { execution_id: report.execution_id } });
          setDescription(
            [report.summary, report.recommendation].filter(Boolean).join('\n\n'),
          );
        } catch {
          // ignore malformed localStorage cache
        }
      }
    }
  }, [searchParams]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Project name is required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await createProject({
        name: name.trim(),
        description: description.trim(),
        status,
        tags: tagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        dueDate: dueDate || undefined,
        implementationSteps,
        awseExecutionId: awseExecutionId || undefined,
        awsePayload: awsePayload ?? undefined,
      });
      window.localStorage.removeItem('nexus_solution_report');
      router.push(`/projects/${encodeURIComponent(created.id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project');
      setSaving(false);
    }
  };

  return (
    <ModuleLayout
      title="Create New Project Workspace"
      subtitle="Provision a PostgreSQL-backed project unifying tasks, conversations, RAG documents, workflows, memory, and reports."
      subnav={projectsSubnav}
      actions={
        <Link
          href="/projects"
          className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 transition-all flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Projects
        </Link>
      }
    >
      <form onSubmit={handleCreate} className="max-w-3xl space-y-6">
        {error && (
          <div className="p-4 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="p-6 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <FolderKanban className="w-4 h-4 text-indigo-400" /> Workspace Details
          </h3>

          <div>
            <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-1.5">
              Project Name
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Smart Irrigation Autonomous Deployment"
              className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-1.5">
              Description / Objective
            </label>
            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Goals, constraints, target architecture..."
              className="w-full p-3.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-1.5">
                Initial Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white outline-none focus:border-indigo-500"
              >
                <option value="Active">Active</option>
                <option value="Planning">Planning</option>
                <option value="In Progress">In Progress</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-1.5">
                Target Due Date
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-1.5">
                Tags (comma-separated)
              </label>
              <input
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-1.5">
              Optional AWSE Execution Import (Seeds Tasks & Linked Report)
            </label>
            <select
              value={awseExecutionId}
              onChange={(e) => {
                setAwseExecutionId(e.target.value);
                const selected = awseRuns.find((r) => r.execution_id === e.target.value);
                if (selected && !name) {
                  setName(selected.problem.slice(0, 64));
                }
              }}
              className="w-full px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white outline-none focus:border-indigo-500"
            >
              <option value="">None — Create empty workspace</option>
              {awseRuns.map((run) => (
                <option key={run.execution_id} value={run.execution_id}>
                  [{run.domain}] {run.problem.slice(0, 72)} ({run.confidence}% conf)
                </option>
              ))}
            </select>
          </div>

          {implementationSteps.length > 0 && (
            <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-indigo-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" /> {implementationSteps.length} AWSE implementation tasks ready to seed
              </div>
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Creating Workspace...' : 'Create Project Workspace'}
        </button>
      </form>
    </ModuleLayout>
  );
}

export default function CreateProjectPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-400">Loading project creator...</div>}>
      <CreateProjectContent />
    </Suspense>
  );
}
