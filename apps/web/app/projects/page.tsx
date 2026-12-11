'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  deleteProject,
  listProjects,
  type ProjectSummary,
} from '@/services/project-report.service';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  FileBarChart2,
  FolderKanban,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';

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

export default function ProjectsHubPage() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listProjects({ q: search.trim() || undefined, status: statusFilter });
      setProjects(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load projects');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadProjects();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadProjects]);

  const handleDelete = async (proj: ProjectSummary) => {
    if (!confirm(`Delete project "${proj.name}" and its tasks & activity log?`)) return;
    setBusyId(proj.id);
    setError(null);
    try {
      await deleteProject(proj.id);
      setProjects((prev) => prev.filter((p) => p.id !== proj.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete project');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ModuleLayout
      title="Engineering Projects & Workspaces"
      subtitle="Persistent multi-agent workspaces unifying tasks, conversations, RAG documents, workflows, memory, and reports."
      badge={`${projects.length} Workspaces`}
      subnav={projectsSubnav}
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadProjects()}
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <Link
            href="/projects/create"
            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-all shadow-md shadow-indigo-600/30 flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> New Project
          </Link>
        </div>
      }
    >
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="relative w-full sm:max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search projects by title or description..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Planning">Planning</option>
            <option value="In Progress">In Progress</option>
            <option value="Completed">Completed</option>
          </select>
        </div>

        {error && (
          <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400" /> {error}
            </span>
            <button onClick={() => void loadProjects()} className="underline">
              Retry
            </button>
          </div>
        )}

        {loading && projects.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((k) => (
              <div key={k} className="h-48 rounded-2xl bg-slate-900/50 border border-slate-800 animate-pulse" />
            ))}
          </div>
        ) : projects.length === 0 ? (
          <div className="p-12 rounded-2xl bg-slate-900/50 border border-slate-800 text-center space-y-3">
            <FolderKanban className="w-9 h-9 text-slate-500 mx-auto" />
            <h3 className="text-base font-bold text-white">No persistent project workspaces yet</h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Create your first workspace to organize multi-agent tasks, AWSE deliverables, RAG documents, workflows, and reports.
            </p>
            <Link
              href="/projects/create"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <Plus className="w-3.5 h-3.5" /> Create Workspace
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {projects.map((p) => (
              <div
                key={p.id}
                className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 hover:border-indigo-500/40 transition-all flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-300">
                      {p.status} · {p.role}
                    </span>
                    {p.role === 'OWNER' && (
                      <button
                        type="button"
                        disabled={busyId === p.id}
                        onClick={() => void handleDelete(p)}
                        className="rounded-lg p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400"
                        title="Delete project"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <Link href={`/projects/${encodeURIComponent(p.id)}`} className="block group">
                    <h3 className="text-base font-bold text-white group-hover:text-indigo-300 transition-colors">
                      {p.name}
                    </h3>
                    <p className="text-xs text-slate-400 line-clamp-2 mt-1">
                      {p.description || 'Collaborative multi-agent engineering workspace.'}
                    </p>
                  </Link>
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                      <span>Completion</span>
                      <span className="font-semibold text-emerald-400">{p.progress}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-400"
                        style={{ width: `${Math.min(100, Math.max(0, p.progress))}%` }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px] text-slate-400 border-t border-slate-800 pt-3">
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3 text-emerald-400" /> {p.tasksCount} tasks
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <FileBarChart2 className="w-3 h-3 text-cyan-400" /> {p.reportsCount} reports
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="w-3 h-3 text-indigo-400" /> {p.membersCount} members
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                      <Clock className="w-3 h-3" /> {new Date(p.updatedAt).toLocaleDateString()}
                    </span>
                    <Link
                      href={`/projects/${encodeURIComponent(p.id)}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-400 hover:text-indigo-300"
                    >
                      Open Workspace <ArrowUpRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
