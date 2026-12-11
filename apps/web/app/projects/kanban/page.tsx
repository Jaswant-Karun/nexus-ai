'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  listAllProjectTasks,
  listProjects,
  updateProjectTask,
  type ProjectSummary,
  type ProjectTaskItem,
} from '@/services/project-report.service';
import { AlertCircle, ArrowRight, Bot, RefreshCw } from 'lucide-react';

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

const COLUMNS: Array<{ key: ProjectTaskItem['status']; label: string; accent: string }> = [
  { key: 'TODO', label: 'To Do', accent: 'border-slate-700' },
  { key: 'IN_PROGRESS', label: 'In Progress', accent: 'border-indigo-500/40' },
  { key: 'REVIEW', label: 'Review', accent: 'border-amber-500/40' },
  { key: 'DONE', label: 'Done', accent: 'border-emerald-500/40' },
];

export default function ProjectKanbanPage() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [tasks, setTasks] = useState<ProjectTaskItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadBoard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [projs, taskList] = await Promise.all([
        listProjects(),
        listAllProjectTasks({ projectId: selectedProjectId || undefined }),
      ]);
      setProjects(projs);
      setTasks(taskList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Kanban board');
    } finally {
      setLoading(false);
    }
  }, [selectedProjectId]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  const moveTask = async (task: ProjectTaskItem, nextStatus: ProjectTaskItem['status']) => {
    try {
      await updateProjectTask(task.projectId, task.id, { status: nextStatus });
      await loadBoard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to move task');
    }
  };

  return (
    <ModuleLayout
      title="Project Kanban Board"
      subtitle="Move human and agent deliverables across persisted workflow columns."
      subnav={projectsSubnav}
      actions={
        <div className="flex items-center gap-2">
          <select
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200"
          >
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <Link
            href="/projects/tasks"
            className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700"
          >
            List View
          </Link>
        </div>
      }
    >
      {error && (
        <div className="mb-4 p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400" /> {error}
        </div>
      )}

      {loading && tasks.length === 0 ? (
        <div className="p-10 text-center text-xs text-slate-400">
          <RefreshCw className="w-4 h-4 animate-spin inline mr-2" /> Loading Kanban board...
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {COLUMNS.map((col) => {
            const colTasks = tasks.filter((t) => t.status === col.key);
            return (
              <div
                key={col.key}
                className={`rounded-2xl border bg-slate-900/60 p-3.5 space-y-3 ${col.accent}`}
              >
                <div className="flex items-center justify-between text-xs font-bold text-white">
                  <span>{col.label}</span>
                  <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                    {colTasks.length}
                  </span>
                </div>
                {colTasks.length === 0 ? (
                  <p className="text-[11px] text-slate-500 py-4 text-center">No tasks</p>
                ) : (
                  <div className="space-y-2.5">
                    {colTasks.map((t) => (
                      <div
                        key={t.id}
                        className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2 text-xs"
                      >
                        <div className="font-semibold text-white">{t.title}</div>
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span className="truncate">{t.project?.name ?? ''}</span>
                          <span className="font-semibold text-indigo-300">{t.priority}</span>
                        </div>
                        {t.assigneeName && (
                          <div className="text-[11px] text-slate-400 flex items-center gap-1">
                            {t.assigneeType === 'AGENT' && <Bot className="w-3 h-3 text-cyan-400" />}
                            <span>{t.assigneeName}</span>
                          </div>
                        )}
                        <div className="flex flex-wrap gap-1 pt-1">
                          {COLUMNS.filter((c) => c.key !== col.key).map((target) => (
                            <button
                              key={target.key}
                              type="button"
                              onClick={() => void moveTask(t, target.key)}
                              className="inline-flex items-center gap-0.5 rounded bg-slate-800 hover:bg-indigo-600 px-2 py-0.5 text-[10px] text-slate-200 hover:text-white"
                            >
                              <ArrowRight className="w-2.5 h-2.5" /> {target.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </ModuleLayout>
  );
}
