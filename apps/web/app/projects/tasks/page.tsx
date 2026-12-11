'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  createProjectTask,
  deleteProjectTask,
  listAllProjectTasks,
  listProjects,
  updateProjectTask,
  type ProjectSummary,
  type ProjectTaskItem,
} from '@/services/project-report.service';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Circle,
  Plus,
  RefreshCw,
  Search,
  Trash2,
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

export default function ProjectTasksPage() {
  const [tasks, setTasks] = useState<ProjectTaskItem[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newPriority, setNewPriority] = useState<ProjectTaskItem['priority']>('MEDIUM');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [projList, taskList] = await Promise.all([
        listProjects(),
        listAllProjectTasks({
          projectId: selectedProjectId || undefined,
          status: statusFilter !== 'ALL' ? statusFilter : undefined,
          q: search.trim() || undefined,
        }),
      ]);
      setProjects(projList);
      setTasks(taskList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tasks');
    } finally {
      setLoading(false);
    }
  }, [selectedProjectId, statusFilter, search]);

  useEffect(() => {
    const t = setTimeout(() => void loadData(), 160);
    return () => clearTimeout(t);
  }, [loadData]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProj = selectedProjectId || projects[0]?.id;
    if (!targetProj || !newTitle.trim()) return;
    try {
      await createProjectTask(targetProj, { title: newTitle.trim(), priority: newPriority });
      setNewTitle('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create task');
    }
  };

  const handleCycle = async (t: ProjectTaskItem) => {
    const order: ProjectTaskItem['status'][] = ['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE'];
    const next = order[(order.indexOf(t.status) + 1) % order.length];
    try {
      await updateProjectTask(t.projectId, t.id, { status: next });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update task');
    }
  };

  return (
    <ModuleLayout
      title="Project Tasks & Deliverables"
      subtitle="PostgreSQL-persisted tasks synchronized across project workspaces and AWSE plans."
      badge={`${tasks.length} Tasks`}
      subnav={projectsSubnav}
      actions={
        <Link
          href="/projects/kanban"
          className="px-3.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-semibold text-slate-200 hover:bg-slate-800"
        >
          Kanban Board
        </Link>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-col md:flex-row gap-3 p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter tasks..."
              className="w-full pl-9 pr-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white outline-none"
            />
          </div>
          <select
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200"
          >
            <option value="">All Accessible Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200"
          >
            <option value="ALL">All Statuses</option>
            <option value="TODO">To Do</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="REVIEW">Review</option>
            <option value="DONE">Done</option>
          </select>
        </div>

        {projects.length > 0 && (
          <form
            onSubmit={handleAdd}
            className="flex flex-col sm:flex-row gap-2 p-4 rounded-2xl bg-slate-900/60 border border-slate-800"
          >
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={`Add task to "${(projects.find((p) => p.id === selectedProjectId) ?? projects[0]).name}"...`}
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm text-white"
            />
            <select
              value={newPriority}
              onChange={(e) => setNewPriority(e.target.value as ProjectTaskItem['priority'])}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              <option value="LOW">Low</option>
              <option value="MEDIUM">Medium</option>
              <option value="HIGH">High</option>
              <option value="CRITICAL">Critical</option>
            </select>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-semibold text-white"
            >
              <Plus className="w-4 h-4" /> Add Task
            </button>
          </form>
        )}

        {error && (
          <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400" /> {error}
          </div>
        )}

        {loading && tasks.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">
            <RefreshCw className="w-4 h-4 animate-spin inline mr-2" /> Loading tasks...
          </div>
        ) : tasks.length === 0 ? (
          <div className="p-10 rounded-2xl border border-slate-800 bg-slate-900/50 text-center text-xs text-slate-400">
            No tasks found matching your filters.
          </div>
        ) : (
          <div className="space-y-2.5">
            {tasks.map((t) => (
              <div
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3 text-xs"
              >
                <button
                  type="button"
                  onClick={() => void handleCycle(t)}
                  className="flex items-center gap-3 text-left flex-1 min-w-[200px]"
                >
                  {t.status === 'DONE' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <Circle className="w-4 h-4 text-indigo-400 shrink-0" />
                  )}
                  <div>
                    <div className={`font-semibold ${t.status === 'DONE' ? 'line-through text-slate-400' : 'text-white'}`}>
                      {t.title}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {t.project?.name ?? t.projectId} · {t.status} · {t.priority}{' '}
                      {t.assigneeName && (
                        <>
                          ·{' '}
                          {t.assigneeType === 'AGENT' && <Bot className="w-3 h-3 inline text-cyan-400 mr-0.5" />}
                          {t.assigneeName}
                        </>
                      )}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteProjectTask(t.projectId, t.id);
                    await loadData();
                  }}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
