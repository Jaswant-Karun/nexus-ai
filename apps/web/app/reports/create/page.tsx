'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { listAwseExecutions, type AwseExecutionSummary } from '@/services/orchestration.service';
import {
  createReport,
  listProjects,
  type ProjectSummary,
  type ReportSummary,
} from '@/services/project-report.service';
import { AlertCircle, ArrowLeft, FileBarChart2, Sparkles } from 'lucide-react';

const reportsSubnav = [
  { label: 'All Reports', href: '/reports' },
  { label: 'Create Report', href: '/reports/create' },
  { label: 'Export Engine', href: '/reports/export' },
  { label: 'Archive History', href: '/reports/history' },
];

function CreateReportContent() {
  const router = useRouter();
  const params = useSearchParams();

  const [title, setTitle] = useState('');
  const [type, setType] = useState('Project Audit');
  const [status, setStatus] = useState<ReportSummary['status']>('PUBLISHED');
  const [projectId, setProjectId] = useState(params.get('projectId') ?? '');
  const [awseExecutionId, setAwseExecutionId] = useState(params.get('awseExecutionId') ?? '');
  const [prompt, setPrompt] = useState(
    'Synthesize execution telemetry, task completion, workflow reliability, and key operational recommendations.',
  );
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [awseRuns, setAwseRuns] = useState<AwseExecutionSummary[]>([]);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listProjects().then(setProjects).catch(() => setProjects([]));
    listAwseExecutions(15).then(setAwseRuns).catch(() => setAwseRuns([]));
  }, []);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Report title is required.');
      return;
    }
    setGenerating(true);
    setError(null);
    try {
      const created = await createReport({
        title: title.trim(),
        type,
        status,
        projectId: projectId || null,
        awseExecutionId: awseExecutionId || null,
        prompt: prompt.trim(),
      });
      router.push(`/reports/${encodeURIComponent(created.id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Report generation failed');
      setGenerating(false);
    }
  };

  return (
    <ModuleLayout
      title="Generate Intelligence Report"
      subtitle="Synthesize grounded reports from real database metrics, project workspaces, and AWSE runs."
      subnav={reportsSubnav}
      actions={
        <Link
          href="/reports"
          className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Reports
        </Link>
      }
    >
      <form onSubmit={handleGenerate} className="max-w-3xl space-y-6">
        {error && (
          <div className="p-4 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400" /> {error}
          </div>
        )}

        <div className="p-6 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <FileBarChart2 className="w-4 h-4 text-indigo-400" /> Report Specification
          </h3>

          <div>
            <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-1.5">
              Report Title
            </label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Q4 Engineering Workspace & Multi-Agent Telemetry Audit"
              className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-1.5">
                Report Focus Domain
              </label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white"
              >
                <option value="Project Audit">Project Audit & Progress</option>
                <option value="AWSE Execution">AWSE Multi-Agent Specification</option>
                <option value="Infrastructure & SLA">System Performance & SLA</option>
                <option value="Security Audit">Security & RBAC Compliance</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-1.5">
                Publication Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ReportSummary['status'])}
                className="w-full px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white"
              >
                <option value="PUBLISHED">Published</option>
                <option value="DRAFT">Draft</option>
                <option value="VERIFIED">Verified</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-1.5">
                Link to Project Workspace (Optional)
              </label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white"
              >
                <option value="">Organization-wide</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-1.5">
                Synthesize from AWSE Run (Optional)
              </label>
              <select
                value={awseExecutionId}
                onChange={(e) => {
                  setAwseExecutionId(e.target.value);
                  const found = awseRuns.find((r) => r.execution_id === e.target.value);
                  if (found && !title) setTitle(`AWSE Report: ${found.problem.slice(0, 60)}`);
                }}
                className="w-full px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white"
              >
                <option value="">Use Project & Workflow DB Telemetry</option>
                {awseRuns.map((r) => (
                  <option key={r.execution_id} value={r.execution_id}>
                    [{r.domain}] {r.problem.slice(0, 60)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-1.5">
              Analyst Instructions
            </label>
            <textarea
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="w-full p-3.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={generating}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          <Sparkles className="w-4 h-4" />
          {generating ? 'Synthesizing & Persisting...' : 'Generate Persistent Report'}
        </button>
      </form>
    </ModuleLayout>
  );
}

export default function CreateReportPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-400">Loading report generator...</div>}>
      <CreateReportContent />
    </Suspense>
  );
}
