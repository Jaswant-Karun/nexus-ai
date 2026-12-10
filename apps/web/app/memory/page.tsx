'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  memoryService,
  type MemoryPolicyRecord,
  type MemoryRecord,
} from '@/services/memory.service';
import {
  Brain,
  Check,
  Clock,
  Edit3,
  FolderKanban,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';

export const memorySubnav = [
  { label: 'Overview', href: '/memory' },
  { label: 'Long-Term Memory', href: '/memory/long-term' },
  { label: 'Session & Working', href: '/memory/session' },
  { label: 'Project & Agent Context', href: '/memory/context' },
  { label: 'Settings', href: '/memory/settings' },
];

interface ProjectOption {
  id: string;
  name: string;
}

const SCOPES = ['all', 'conversation', 'project', 'long_term', 'working', 'agent'] as const;

export default function MemoryHubPage() {
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [policy, setPolicy] = useState<MemoryPolicyRecord | null>(null);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [scopeFilter, setScopeFilter] = useState<string>('all');
  const [projectId, setProjectId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [semanticHits, setSemanticHits] = useState<MemoryRecord[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Create form
  const [newContent, setNewContent] = useState('');
  const [newScope, setNewScope] = useState<string>('long_term');
  const [newImportance, setNewImportance] = useState(7);
  const [newProjectId, setNewProjectId] = useState('');

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editImportance, setEditImportance] = useState(5);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [memRes, projRes] = await Promise.all([
        memoryService.list({
          scope: scopeFilter === 'all' ? undefined : scopeFilter,
          projectId: projectId || undefined,
        }),
        fetch('/api/projects', { credentials: 'include' }).then((r) => r.json()).catch(() => null),
      ]);

      if (!memRes.success) {
        setError(memRes.error || 'Failed to load memories.');
      } else {
        setMemories(memRes.data ?? []);
        if (memRes.policy) setPolicy(memRes.policy);
      }

      if (projRes?.success && Array.isArray(projRes.data)) {
        setProjects(projRes.data.map((p: { id: string; name: string }) => ({ id: p.id, name: p.name })));
      }
    } catch {
      setError('Unable to reach memory service.');
    } finally {
      setLoading(false);
    }
  }, [scopeFilter, projectId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim().length < 2) {
      setSemanticHits(null);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await memoryService.search({
        query: searchQuery.trim(),
        scope: scopeFilter === 'all' ? undefined : scopeFilter,
        projectId: projectId || undefined,
      });
      if (res.success) {
        setSemanticHits(res.data ?? []);
      } else {
        setError(res.error || 'Semantic search failed.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await memoryService.create({
        content: newContent.trim(),
        scope: newScope,
        importance: newImportance,
        projectId: newScope === 'project' ? newProjectId || projectId || undefined : newProjectId || undefined,
      });
      if (!res.success) {
        setError(res.error || 'Failed to store memory.');
      } else {
        setNewContent('');
        setSemanticHits(null);
        await loadData();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleApproveToggle = async (m: MemoryRecord) => {
    const res = await memoryService.update({ id: m.id, approved: !m.approved });
    if (res.success && res.data) {
      setMemories((prev) => prev.map((x) => (x.id === m.id ? res.data! : x)));
    }
  };

  const handleEnableToggle = async (m: MemoryRecord) => {
    const res = await memoryService.update({ id: m.id, enabled: !m.enabled });
    if (res.success && res.data) {
      setMemories((prev) => prev.map((x) => (x.id === m.id ? res.data! : x)));
    }
  };

  const handleSaveEdit = async (id: string) => {
    if (!editContent.trim()) return;
    const res = await memoryService.update({ id, content: editContent.trim(), importance: editImportance });
    if (res.success && res.data) {
      setMemories((prev) => prev.map((x) => (x.id === id ? res.data! : x)));
      setEditingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    const res = await memoryService.remove(id);
    if (res.success) {
      setMemories((prev) => prev.filter((x) => x.id !== id));
      if (semanticHits) setSemanticHits((prev) => prev?.filter((x) => x.id !== id) ?? null);
    }
  };

  const displayedMemories = semanticHits ?? memories;
  const stats = useMemo(() => {
    const pending = memories.filter((m) => !m.approved).length;
    const projectCount = memories.filter((m) => m.scope === 'project').length;
    const longTermCount = memories.filter((m) => m.scope === 'long_term').length;
    return { total: memories.length, pending, projectCount, longTermCount };
  }, [memories]);

  return (
    <ModuleLayout
      title="Persistent AI Memory Core"
      subtitle="PostgreSQL + Qdrant vector memory across conversations, projects, working state, and agent runs"
      subnav={memorySubnav}
      actions={
        <div className="flex items-center gap-2">
          <button
            onClick={() => void loadData()}
            className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-xs text-slate-200 flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <Link
            href="/memory/settings"
            className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
          >
            Policies
          </Link>
        </div>
      }
    >
      <div className="space-y-6">
        {policy && !policy.memoryEnabled && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
            <span>Memory recording is currently disabled by your privacy policy.</span>
            <Link href="/memory/settings" className="underline font-semibold">
              Enable in Memory Settings
            </Link>
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center justify-between gap-2">
            <span>{error}</span>
            <button onClick={() => void loadData()} className="underline font-semibold">
              Retry
            </button>
          </div>
        )}

        {/* Real DB Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            <span className="text-[11px] uppercase tracking-wider text-slate-400">Stored Memories</span>
            <div className="text-2xl font-bold text-white mt-1">{stats.total}</div>
            <p className="text-[11px] text-slate-500 mt-0.5">Active unexpired records</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            <span className="text-[11px] uppercase tracking-wider text-slate-400">Long-Term Facts</span>
            <div className="text-2xl font-bold text-indigo-400 mt-1">{stats.longTermCount}</div>
            <p className="text-[11px] text-slate-500 mt-0.5">{stats.pending} awaiting approval</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            <span className="text-[11px] uppercase tracking-wider text-slate-400">Project Memories</span>
            <div className="text-2xl font-bold text-emerald-400 mt-1">{stats.projectCount}</div>
            <p className="text-[11px] text-slate-500 mt-0.5">Role-isolated per workspace</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            <span className="text-[11px] uppercase tracking-wider text-slate-400">Vector Semantic</span>
            <div className="text-2xl font-bold text-cyan-400 mt-1">
              {policy?.semanticSearchEnabled ? 'Active' : 'Lexical'}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">Qdrant + PostgreSQL hybrid</p>
          </div>
        </div>

        {/* Create Memory & Semantic Search */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form onSubmit={handleCreate} className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-indigo-400" /> Add Persistent Memory
            </h2>
            <textarea
              rows={2}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="Store a user preference, project constraint, architecture decision, or working note..."
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs sm:text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select
                value={newScope}
                onChange={(e) => setNewScope(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"
              >
                <option value="long_term">Long-Term</option>
                <option value="project">Project</option>
                <option value="conversation">Conversation</option>
                <option value="working">Working (TTL)</option>
                <option value="agent">Agent Context</option>
              </select>
              <select
                value={newProjectId}
                onChange={(e) => setNewProjectId(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"
              >
                <option value="">Personal / Workspace</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    Project: {p.name}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300">
                <span>Imp:</span>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={newImportance}
                  onChange={(e) => setNewImportance(Number(e.target.value))}
                  className="w-full"
                />
                <span className="font-mono text-indigo-400">{newImportance}</span>
              </div>
            </div>
            <button
              type="submit"
              disabled={saving || !newContent.trim() || (policy ? !policy.memoryEnabled : false)}
              className="w-full sm:w-auto px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold text-white"
            >
              {saving ? 'Saving...' : 'Save Memory'}
            </button>
          </form>

          <form onSubmit={handleSemanticSearch} className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3 flex flex-col justify-between">
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-cyan-400" /> Hybrid Semantic Recall
              </h2>
              <p className="text-xs text-slate-400">
                Search approved active memories using Qdrant embeddings blended with PostgreSQL relevance.
              </p>
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      if (!e.target.value.trim()) setSemanticHits(null);
                    }}
                    placeholder="Recall memories by meaning or keyword..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs sm:text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white"
                >
                  Recall
                </button>
                {semanticHits && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSemanticHits(null);
                    }}
                    className="px-3 py-2 rounded-xl bg-slate-800 text-xs text-slate-300"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80">
              <FolderKanban className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200"
              >
                <option value="">All Accessible Projects & Personal</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </form>
        </div>

        {/* Scope Tabs */}
        <div className="flex flex-wrap gap-2">
          {SCOPES.map((s) => (
            <button
              key={s}
              onClick={() => setScopeFilter(s)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium capitalize transition-colors ${
                scopeFilter === s
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              {s.replace('_', '-')}
            </button>
          ))}
        </div>

        {/* Memory List */}
        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading persistent memories...
          </div>
        ) : displayedMemories.length === 0 ? (
          <div className="p-8 text-center rounded-2xl bg-slate-900/40 border border-slate-800 space-y-2">
            <Brain className="w-8 h-8 text-slate-600 mx-auto" />
            <p className="text-sm text-slate-300 font-medium">No memories match this filter</p>
            <p className="text-xs text-slate-500">Add a memory above or run a chat/AWSE session to build context.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {displayedMemories.map((m) => (
              <div
                key={m.id}
                className={`p-4 rounded-2xl border transition-colors ${
                  m.enabled
                    ? 'bg-slate-900/60 border-slate-800'
                    : 'bg-slate-950/60 border-slate-800/50 opacity-70'
                }`}
              >
                {editingId === m.id ? (
                  <div className="space-y-2">
                    <textarea
                      rows={2}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-indigo-500 text-xs sm:text-sm text-white"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs text-slate-300 flex items-center gap-2">
                        Importance:
                        <input
                          type="number"
                          min={1}
                          max={10}
                          value={editImportance}
                          onChange={(e) => setEditImportance(Number(e.target.value))}
                          className="w-16 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs"
                        />
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setEditingId(null)}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 text-xs text-slate-300 flex items-center gap-1"
                        >
                          <X className="w-3 h-3" /> Cancel
                        </button>
                        <button
                          onClick={() => void handleSaveEdit(m.id)}
                          className="px-3 py-1 rounded-lg bg-indigo-600 text-xs text-white flex items-center gap-1"
                        >
                          <Check className="w-3 h-3" /> Save
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                        <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 uppercase">
                          {m.scope.replace('_', ' ')}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                          Imp {m.importance}/10
                        </span>
                        {!m.approved && (
                          <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            Pending Approval
                          </span>
                        )}
                        {m.project && (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            Project: {m.project.name}
                          </span>
                        )}
                        {m.expiresAt && (
                          <span className="px-2 py-0.5 rounded bg-slate-950 text-slate-400 border border-slate-800 flex items-center gap-1">
                            <Clock className="w-2.5 h-2.5" /> Exp {new Date(m.expiresAt).toLocaleDateString()}
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-slate-200 break-words leading-relaxed">{m.content}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => void handleApproveToggle(m)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                          m.approved
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                            : 'bg-amber-500/20 border-amber-500/40 text-amber-200'
                        }`}
                      >
                        {m.approved ? 'Approved' : 'Approve'}
                      </button>
                      <button
                        onClick={() => void handleEnableToggle(m)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                          m.enabled
                            ? 'bg-slate-800 border-slate-700 text-slate-200'
                            : 'bg-slate-950 border-slate-800 text-slate-500'
                        }`}
                      >
                        {m.enabled ? 'Enabled' : 'Disabled'}
                      </button>
                      <button
                        onClick={() => {
                          setEditingId(m.id);
                          setEditContent(m.content);
                          setEditImportance(m.importance);
                        }}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                        title="Edit memory"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => void handleDelete(m.id)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                        title="Delete memory"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
