'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  downloadReportExport,
  listProjects,
  listReports,
  type ProjectSummary,
  type ReportSummary,
} from '@/services/project-report.service';
import { ArrowUpRight, Download, FileBarChart2, Plus, RefreshCw } from 'lucide-react';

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

export default function ProjectReportsPage() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    listProjects()
      .then((list) => {
        setProjects(list);
        if (list[0]?.id) setSelectedId(list[0].id);
        else setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    setLoading(true);
    listReports({ projectId: selectedId })
      .then(setReports)
      .catch(() => setReports([]))
      .finally(() => setLoading(false));
  }, [selectedId]);

  return (
    <ModuleLayout
      title="Project Reports & Deliverables"
      subtitle="Versioned analytical audits and AWSE execution reports bound to your project workspace."
      subnav={projectsSubnav}
      actions={
        <div className="flex items-center gap-2">
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <Link
            href={selectedId ? `/reports/create?projectId=${encodeURIComponent(selectedId)}` : '/reports/create'}
            className="px-3 py-1.5 rounded-xl bg-indigo-600 text-xs font-semibold text-white inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> New Report
          </Link>
        </div>
      }
    >
      {loading ? (
        <div className="p-10 text-center text-xs text-slate-400">
          <RefreshCw className="w-4 h-4 animate-spin inline mr-2" /> Loading project reports...
        </div>
      ) : reports.length === 0 ? (
        <div className="p-10 rounded-2xl border border-slate-800 bg-slate-900/50 text-center space-y-2">
          <FileBarChart2 className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="text-xs text-slate-400">No reports generated for this project yet.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {reports.map((r) => (
            <div key={r.id} className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-white">{r.title}</div>
                <p className="text-xs text-slate-400 mt-1 line-clamp-2">{r.summary}</p>
                <div className="text-[11px] text-slate-500 mt-1">
                  {r.type} · v{r.version} · {r.status} · {r.author}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void downloadReportExport(r.id, 'pdf')}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> PDF
                </button>
                <Link
                  href={`/reports/${encodeURIComponent(r.id)}`}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white inline-flex items-center gap-1"
                >
                  Read <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </ModuleLayout>
  );
}
