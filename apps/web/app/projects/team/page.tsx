'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  addProjectMember,
  getProject,
  listProjects,
  removeProjectMember,
  type ProjectDetail,
  type ProjectSummary,
} from '@/services/project-report.service';
import { AlertCircle, RefreshCw, Trash2, Users } from 'lucide-react';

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

export default function ProjectTeamPage() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'EDITOR' | 'VIEWER' | 'OWNER'>('EDITOR');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMemberData = useCallback(async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      setDetail(await getProject(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load members');
    } finally {
      setLoading(false);
    }
  }, []);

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
    if (selectedId) void loadMemberData(selectedId);
  }, [selectedId, loadMemberData]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !email.trim()) return;
    setError(null);
    try {
      await addProjectMember(selectedId, email.trim(), role);
      setEmail('');
      await loadMemberData(selectedId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add member');
    }
  };

  return (
    <ModuleLayout
      title="Project Team & Access Control"
      subtitle="Manage persistent project ownership, editor, and viewer memberships."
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
      <div className="space-y-4">
        {error && (
          <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400" /> {error}
          </div>
        )}

        {detail?.myRole === 'OWNER' && (
          <form onSubmit={handleAdd} className="flex flex-col sm:flex-row gap-2 p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Invite org user by email..."
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm text-white"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as 'EDITOR' | 'VIEWER' | 'OWNER')}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              <option value="EDITOR">EDITOR</option>
              <option value="VIEWER">VIEWER</option>
              <option value="OWNER">OWNER</option>
            </select>
            <button type="submit" className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-semibold text-white">
              Assign Role
            </button>
          </form>
        )}

        {loading ? (
          <div className="p-10 text-center text-xs text-slate-400">
            <RefreshCw className="w-4 h-4 animate-spin inline mr-2" /> Loading team...
          </div>
        ) : !detail ? (
          <div className="p-10 rounded-2xl border border-slate-800 bg-slate-900/50 text-center text-xs text-slate-400">
            Select or create a project to manage team members.
          </div>
        ) : (
          <div className="space-y-2.5">
            {detail.members.map((m) => (
              <div key={m.id} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3 text-xs">
                <div className="flex items-center gap-3">
                  <Users className="w-4 h-4 text-indigo-400" />
                  <div>
                    <div className="font-semibold text-white">{m.user.name || m.user.email}</div>
                    <div className="text-[11px] text-slate-400">{m.user.email}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-indigo-500/15 border border-indigo-500/30 px-2.5 py-0.5 text-[10px] font-semibold text-indigo-300">
                    {m.role}
                  </span>
                  {detail.myRole === 'OWNER' && m.userId !== detail.ownerId && (
                    <button
                      type="button"
                      onClick={async () => {
                        await removeProjectMember(detail.id, m.userId);
                        await loadMemberData(detail.id);
                      }}
                      className="text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
