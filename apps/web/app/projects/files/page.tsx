'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { getProject, listProjects, type ProjectDetail, type ProjectSummary } from '@/services/project-report.service';
import { FileText, RefreshCw } from 'lucide-react';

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

export default function ProjectFilesPage() {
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
      title="Project Storage & Knowledge Assets"
      subtitle="Documents and uploaded files attached to this project workspace."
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
          <Link href="/storage" className="px-3 py-1.5 rounded-xl bg-slate-800 text-xs text-white border border-slate-700">
            Storage Hub
          </Link>
        </div>
      }
    >
      {loading ? (
        <div className="p-10 text-center text-xs text-slate-400">
          <RefreshCw className="w-4 h-4 animate-spin inline mr-2" /> Loading project assets...
        </div>
      ) : !detail || (detail.documents.length === 0 && detail.storageFiles.length === 0) ? (
        <div className="p-10 rounded-2xl border border-slate-800 bg-slate-900/50 text-center space-y-2">
          <FileText className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="text-xs text-slate-400">No documents or files linked to this project yet.</p>
          {detail && (
            <Link href={`/projects/${encodeURIComponent(detail.id)}`} className="text-xs text-indigo-400 hover:underline">
              Link Knowledge Documents in Project Workspace →
            </Link>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {detail.documents.map((d) => (
            <div key={d.id} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 flex items-center justify-between text-xs">
              <div>
                <div className="font-semibold text-white">{d.title}</div>
                <div className="text-[11px] text-slate-400">
                  Knowledge Document · {d.status} · {d.chunkCount} chunks · {Math.round(d.sizeBytes / 1024)} KB
                </div>
              </div>
              <span className="text-cyan-300 font-mono">{d.mimeType}</span>
            </div>
          ))}
          {detail.storageFiles.map((f) => (
            <div key={f.id} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 flex items-center justify-between text-xs">
              <div>
                <div className="font-semibold text-white">{f.name}</div>
                <div className="text-[11px] text-slate-400">
                  Storage File · {f.category} · {Math.round(f.sizeBytes / 1024)} KB
                </div>
              </div>
              <span className="text-slate-300 font-mono">{f.mimeType}</span>
            </div>
          ))}
        </div>
      )}
    </ModuleLayout>
  );
}
