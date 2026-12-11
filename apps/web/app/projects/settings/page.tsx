'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  deleteProject,
  listProjects,
  updateProject,
  type ProjectSummary,
} from '@/services/project-report.service';
import { AlertCircle, CheckCircle2, RefreshCw, Save, Trash2 } from 'lucide-react';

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

export default function ProjectSettingsPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState('Active');
  const [progress, setProgress] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    listProjects()
      .then((list) => {
        setProjects(list);
        if (list[0]) {
          setSelectedId(list[0].id);
          setName(list[0].name);
          setDescription(list[0].description);
          setStatus(list[0].status);
          setProgress(list[0].progress);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const handleSelect = (id: string) => {
    setSelectedId(id);
    const p = projects.find((x) => x.id === id);
    if (p) {
      setName(p.name);
      setDescription(p.description);
      setStatus(p.status);
      setProgress(p.progress);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await updateProject(selectedId, { name, description, status, progress });
      setNotice('Saved project settings to PostgreSQL.');
      setProjects(await listProjects());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedId || !confirm('Delete this project workspace permanently?')) return;
    try {
      await deleteProject(selectedId);
      router.push('/projects');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  return (
    <ModuleLayout
      title="Project Settings & Governance"
      subtitle="Update persistent workspace metadata, status, and ownership settings."
      subnav={projectsSubnav}
      actions={
        <select
          value={selectedId}
          onChange={(e) => handleSelect(e.target.value)}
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
          <RefreshCw className="w-4 h-4 animate-spin inline mr-2" /> Loading project settings...
        </div>
      ) : !selectedId ? (
        <div className="p-10 rounded-2xl border border-slate-800 bg-slate-900/50 text-center text-xs text-slate-400">
          Create a project first to manage settings.
        </div>
      ) : (
        <form onSubmit={handleSave} className="max-w-2xl space-y-5">
          {error && (
            <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400" /> {error}
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" /> {notice}
            </div>
          )}
          <div className="p-6 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1.5">Project Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1.5">Description</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5">Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                >
                  <option value="Active">Active</option>
                  <option value="Planning">Planning</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Completed">Completed</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5">Progress (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={progress}
                  onChange={(e) => setProgress(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleDelete}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20"
            >
              <Trash2 className="w-4 h-4" /> Delete Project
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-5 py-2 text-xs font-semibold text-white"
            >
              <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      )}
    </ModuleLayout>
  );
}
