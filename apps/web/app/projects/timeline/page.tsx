'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { getProject, listProjects, type ProjectDetail, type ProjectSummary } from '@/services/project-report.service';
import { Activity, Clock, RefreshCw } from 'lucide-react';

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

export default function ProjectTimelinePage() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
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
    getProject(selectedId)
      .then(setDetail)
      .catch(() => setDetail(null))
      .finally(() => setLoading(false));
  }, [selectedId]);

  return (
    <ModuleLayout
      title="Project Activity Timeline"
      subtitle="Chronological audited stream of tasks, memberships, linked workflows, AWSE imports, and reports."
      subnav={projectsSubnav}
      actions={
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
      }
    >
      {loading ? (
        <div className="p-10 text-center text-xs text-slate-400">
          <RefreshCw className="w-4 h-4 animate-spin inline mr-2" /> Loading project timeline...
        </div>
      ) : !detail || detail.activities.length === 0 ? (
        <div className="p-10 rounded-2xl border border-slate-800 bg-slate-900/50 text-center space-y-2">
          <Activity className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="text-xs text-slate-400">No project timeline events recorded yet.</p>
          <Link href="/projects/create" className="text-xs text-indigo-400 hover:underline">
            Create or edit a project workspace →
          </Link>
        </div>
      ) : (
        <div className="relative pl-6 border-l border-slate-800 space-y-4 my-2">
          {detail.activities.map((a) => (
            <div key={a.id} className="relative rounded-2xl border border-slate-800 bg-slate-900/60 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-indigo-300">{a.actorName}</span>{' '}
                  <span className="text-slate-200">{a.summary}</span>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                  <Clock className="w-3 h-3" /> {new Date(a.createdAt).toLocaleString()}
                </span>
              </div>
              <div className="mt-1 font-mono text-[10px] text-slate-500">
                {a.action} · {a.targetType}
              </div>
            </div>
          ))}
        </div>
      )}
    </ModuleLayout>
  );
}
