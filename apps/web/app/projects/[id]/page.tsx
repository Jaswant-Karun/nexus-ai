'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { listAwseExecutions, type AwseExecutionSummary } from '@/services/orchestration.service';
import {
  addProjectMember,
  createProjectTask,
  createReport,
  deleteProject,
  deleteProjectTask,
  getProject,
  linkProjectAsset,
  removeProjectMember,
  updateProject,
  updateProjectTask,
  type ProjectDetail,
  type ProjectTaskItem,
} from '@/services/project-report.service';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Bot,
  Brain,
  CheckCircle2,
  Circle,
  Clock,
  FileBarChart2,
  FileText,
  GitBranch,
  MessageSquare,
  Plus,
  RefreshCw,
  Sparkles,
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

type TabId = 'overview' | 'assets' | 'workflows' | 'memory' | 'team' | 'activity';

export default function ProjectDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const projectId = params?.id ?? '';

  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [awseRuns, setAwseRuns] = useState<AwseExecutionSummary[]>([]);
  const [tab, setTab] = useState<TabId>('overview');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Forms
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState<ProjectTaskItem['priority']>('MEDIUM');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<'EDITOR' | 'VIEWER' | 'OWNER'>('EDITOR');
  const [memoryKey, setMemoryKey] = useState('architecture_decision');
  const [memoryContent, setMemoryContent] = useState('');
  const [selectedAwseId, setSelectedAwseId] = useState('');
  const [linkDocId, setLinkDocId] = useState('');
  const [linkConvId, setLinkConvId] = useState('');
  const [linkWfId, setLinkWfId] = useState('');

  const loadProject = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError(null);
    try {
      const [proj, awse] = await Promise.all([
        getProject(projectId),
        listAwseExecutions(15).catch(() => []),
      ]);
      setProject(proj);
      setAwseRuns(awse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load project workspace');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  const canEdit = project?.myRole === 'OWNER' || project?.myRole === 'EDITOR';
  const isOwner = project?.myRole === 'OWNER';

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await createProjectTask(projectId, { title: taskTitle.trim(), priority: taskPriority });
      setTaskTitle('');
      await loadProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add task');
    } finally {
      setBusy(false);
    }
  };

  const handleCycleTaskStatus = async (task: ProjectTaskItem) => {
    if (!canEdit) return;
    const order: ProjectTaskItem['status'][] = ['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE'];
    const next = order[(order.indexOf(task.status) + 1) % order.length];
    try {
      await updateProjectTask(projectId, task.id, { status: next });
      await loadProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update task');
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    try {
      await deleteProjectTask(projectId, taskId);
      await loadProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete task');
    }
  };

  const handleStatusChange = async (nextStatus: string) => {
    setBusy(true);
    try {
      await updateProject(projectId, { status: nextStatus });
      await loadProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteProject = async () => {
    if (!project || !confirm(`Permanently delete "${project.name}"?`)) return;
    setBusy(true);
    try {
      await deleteProject(project.id);
      router.push('/projects');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
      setBusy(false);
    }
  };

  const handleImportAwse = async () => {
    if (!selectedAwseId) return;
    setBusy(true);
    setError(null);
    try {
      await linkProjectAsset(projectId, { type: 'awse', targetId: selectedAwseId });
      setSelectedAwseId('');
      setNotice('Imported AWSE execution report and implementation tasks into project.');
      await loadProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AWSE import failed');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateProjectReport = async () => {
    if (!project) return;
    setBusy(true);
    setError(null);
    try {
      const rep = await createReport({
        title: `${project.name} — Workspace Intelligence Report`,
        type: 'Project Audit',
        status: 'PUBLISHED',
        projectId: project.id,
        prompt: `Synthesize current progress, task breakdown, linked workflows, and risks for "${project.name}".`,
      });
      router.push(`/reports/${encodeURIComponent(rep.id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate report');
      setBusy(false);
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memoryContent.trim()) return;
    setBusy(true);
    try {
      await linkProjectAsset(projectId, {
        type: 'memory',
        key: memoryKey.trim() || 'project_note',
        content: memoryContent.trim(),
      });
      setMemoryContent('');
      await loadProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save memory');
    } finally {
      setBusy(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberEmail.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await addProjectMember(projectId, memberEmail.trim(), memberRole);
      setMemberEmail('');
      setNotice('Member permissions saved.');
      await loadProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add member');
    } finally {
      setBusy(false);
    }
  };

  const handleLinkById = async (type: 'conversation' | 'document' | 'workflow', idVal: string) => {
    if (!idVal.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await linkProjectAsset(projectId, { type, targetId: idVal.trim() });
      setLinkConvId('');
      setLinkDocId('');
      setLinkWfId('');
      setNotice(`Linked ${type} cleanly.`);
      await loadProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to link ${type}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModuleLayout
      title={project?.name ?? 'Project Workspace'}
      subtitle={project?.description || 'Unified workspace for tasks, chats, knowledge docs, workflows, memory, and reports.'}
      badge={project ? `${project.status} · ${project.myRole}` : undefined}
      subnav={projectsSubnav}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/projects"
            className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200 hover:bg-slate-800 inline-flex items-center gap-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Projects
          </Link>
          {canEdit && (
            <button
              type="button"
              onClick={handleGenerateProjectReport}
              disabled={busy}
              className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" /> Generate Report
            </button>
          )}
          {isOwner && (
            <button
              type="button"
              onClick={handleDeleteProject}
              disabled={busy}
              className="px-3 py-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-200 text-xs font-semibold hover:bg-rose-500/20 inline-flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
          )}
        </div>
      }
    >
      {error && (
        <div className="mb-4 p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="mb-4 p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {loading && !project ? (
        <div className="p-12 text-center text-sm text-slate-400 flex items-center justify-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin" /> Loading project workspace...
        </div>
      ) : !project ? (
        <div className="p-10 rounded-2xl border border-slate-800 bg-slate-900/60 text-center text-sm text-slate-400">
          Project not found or you do not have membership access.
        </div>
      ) : (
        <div className="space-y-6">
          {/* Stats & Status Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800">
              <div className="text-[11px] text-slate-400">Progress</div>
              <div className="text-lg font-bold text-emerald-400">{project.progress}%</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800">
              <div className="text-[11px] text-slate-400">Tasks</div>
              <div className="text-lg font-bold text-white">{project.tasks.length}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800">
              <div className="text-[11px] text-slate-400">Reports</div>
              <div className="text-lg font-bold text-cyan-400">{project.reports.length}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800">
              <div className="text-[11px] text-slate-400">Workflows & Runs</div>
              <div className="text-lg font-bold text-indigo-400">
                {project.workflows.length} / {project.executions.length}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800">
              <div className="text-[11px] text-slate-400">Docs & Memory</div>
              <div className="text-lg font-bold text-amber-300">
                {project.documents.length} / {project.memories.length}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800">
              <label className="text-[11px] text-slate-400 block mb-1">Workspace Status</label>
              <select
                disabled={!canEdit}
                value={project.status}
                onChange={(e) => void handleStatusChange(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
              >
                <option value="Active">Active</option>
                <option value="Planning">Planning</option>
                <option value="In Progress">In Progress</option>
                <option value="Completed">Completed</option>
              </select>
            </div>
          </div>

          {/* Responsive Tab Bar */}
          <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
            {(
              [
                ['overview', 'Tasks & Overview'],
                ['assets', 'Conversations & Docs'],
                ['workflows', 'Workflows & AWSE'],
                ['memory', 'Memory & Reports'],
                ['team', `Team (${project.members.length})`],
                ['activity', `Activity (${project.activities.length})`],
              ] as Array<[TabId, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  tab === id
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* TAB 1: Tasks & Overview */}
          {tab === 'overview' && (
            <div className="space-y-4">
              {canEdit && (
                <form
                  onSubmit={handleAddTask}
                  className="flex flex-col sm:flex-row gap-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-4"
                >
                  <input
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    placeholder="Add a persistent project task (auto-updates progress)..."
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm text-white outline-none focus:border-indigo-500"
                  />
                  <select
                    value={taskPriority}
                    onChange={(e) => setTaskPriority(e.target.value as ProjectTaskItem['priority'])}
                    className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="CRITICAL">Critical</option>
                  </select>
                  <button
                    type="submit"
                    disabled={busy || !taskTitle.trim()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    <Plus className="w-4 h-4" /> Add Task
                  </button>
                </form>
              )}

              {project.tasks.length === 0 ? (
                <div className="p-8 rounded-2xl border border-slate-800 bg-slate-900/50 text-center text-xs text-slate-400">
                  No tasks in this workspace yet. Add a task above or import an AWSE execution plan.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {project.tasks.map((t) => (
                    <div
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => void handleCycleTaskStatus(t)}
                        className="flex items-center gap-2.5 text-left flex-1 min-w-[200px]"
                        title="Click to cycle status"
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
                          <div className="text-[11px] text-slate-400 flex items-center gap-2 mt-0.5">
                            <span>{t.status}</span>
                            <span>·</span>
                            <span>{t.priority}</span>
                            {t.assigneeName && (
                              <>
                                <span>·</span>
                                <span className="inline-flex items-center gap-1">
                                  {t.assigneeType === 'AGENT' && <Bot className="w-3 h-3 text-cyan-400" />}
                                  {t.assigneeName}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteTask(t.id)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Conversations, Documents & Storage Files */}
          {tab === 'assets' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-indigo-400" /> Project Conversations
                  </h3>
                  <Link href={`/chat?projectId=${encodeURIComponent(project.id)}`} className="text-xs text-indigo-400 hover:underline">
                    Open Chat →
                  </Link>
                </div>
                {canEdit && (
                  <div className="flex gap-2">
                    <input
                      value={linkConvId}
                      onChange={(e) => setLinkConvId(e.target.value)}
                      placeholder="Link existing Conversation ID..."
                      className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => void handleLinkById('conversation', linkConvId)}
                      className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-white hover:bg-slate-700"
                    >
                      Link
                    </button>
                  </div>
                )}
                {project.conversations.length === 0 ? (
                  <p className="text-xs text-slate-400">No linked conversations yet.</p>
                ) : (
                  <div className="space-y-2">
                    {project.conversations.map((c) => (
                      <Link
                        key={c.id}
                        href={`/chat/${encodeURIComponent(c.id)}`}
                        className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs hover:border-indigo-500/40"
                      >
                        <div>
                          <p className="font-semibold text-white">{c.title}</p>
                          <p className="text-[11px] text-slate-400">{c._count.messages} messages</p>
                        </div>
                        <ArrowUpRight className="w-3.5 h-3.5 text-indigo-400" />
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <FileText className="w-4 h-4 text-cyan-400" /> Knowledge Docs & Files
                  </h3>
                  <Link href="/knowledge" className="text-xs text-cyan-400 hover:underline">
                    Knowledge Hub →
                  </Link>
                </div>
                {canEdit && (
                  <div className="flex gap-2">
                    <input
                      value={linkDocId}
                      onChange={(e) => setLinkDocId(e.target.value)}
                      placeholder="Link Knowledge Document ID..."
                      className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => void handleLinkById('document', linkDocId)}
                      className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-white hover:bg-slate-700"
                    >
                      Link
                    </button>
                  </div>
                )}
                {project.documents.length === 0 && project.storageFiles.length === 0 ? (
                  <p className="text-xs text-slate-400">No linked knowledge documents or files yet.</p>
                ) : (
                  <div className="space-y-2">
                    {project.documents.map((d) => (
                      <div key={d.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs flex items-center justify-between">
                        <div>
                          <p className="font-semibold text-white">{d.title}</p>
                          <p className="text-[11px] text-slate-400">{d.status} · {d.chunkCount} chunks</p>
                        </div>
                        <span className="text-[11px] text-cyan-300">{d.mimeType}</span>
                      </div>
                    ))}
                    {project.storageFiles.map((f) => (
                      <div key={f.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs flex items-center justify-between">
                        <span className="font-semibold text-white">{f.name}</span>
                        <span className="text-[11px] text-slate-400">{Math.round(f.sizeBytes / 1024)} KB</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: Workflows & AWSE */}
          {tab === 'workflows' && (
            <div className="space-y-5">
              {canEdit && (
                <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-amber-400" /> Import AWSE Synthesis into Project
                  </h3>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={selectedAwseId}
                      onChange={(e) => setSelectedAwseId(e.target.value)}
                      className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                    >
                      <option value="">Select an AWSE execution to import...</option>
                      {awseRuns.map((r) => (
                        <option key={r.execution_id} value={r.execution_id}>
                          [{r.domain}] {r.problem.slice(0, 72)} ({r.confidence}%)
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={busy || !selectedAwseId}
                      onClick={() => void handleImportAwse()}
                      className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      Import Report & Tasks
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <GitBranch className="w-4 h-4 text-cyan-400" /> Linked DAG Workflows
                  </h3>
                  {canEdit && (
                    <div className="flex gap-2">
                      <input
                        value={linkWfId}
                        onChange={(e) => setLinkWfId(e.target.value)}
                        placeholder="Link Workflow ID..."
                        className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={() => void handleLinkById('workflow', linkWfId)}
                        className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-white hover:bg-slate-700"
                      >
                        Link
                      </button>
                    </div>
                  )}
                  {project.workflows.length === 0 ? (
                    <p className="text-xs text-slate-400">No workflows linked to this project.</p>
                  ) : (
                    project.workflows.map((w) => (
                      <Link
                        key={w.id}
                        href={`/workflows/${encodeURIComponent(w.id)}`}
                        className="block rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs hover:border-cyan-500/40"
                      >
                        <div className="font-semibold text-white">{w.name}</div>
                        <div className="text-[11px] text-slate-400">v{w.version} · {w.status}</div>
                      </Link>
                    ))
                  )}
                </div>

                <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
                  <h3 className="text-sm font-bold text-white">Linked Execution History</h3>
                  {project.executions.length === 0 ? (
                    <p className="text-xs text-slate-400">No workflow executions associated with this workspace yet.</p>
                  ) : (
                    project.executions.map((ex) => (
                      <Link
                        key={ex.id}
                        href={`/workflows/execution?executionId=${encodeURIComponent(ex.id)}`}
                        className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs hover:border-cyan-500/40"
                      >
                        <div>
                          <div className="font-semibold text-white">{ex.workflow.name}</div>
                          <div className="text-[11px] text-slate-400">
                            {ex.status} · {ex.completedNodes}/{ex.totalNodes} nodes · {ex.durationMs}ms
                          </div>
                        </div>
                        <ArrowUpRight className="w-3.5 h-3.5 text-cyan-400" />
                      </Link>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: Project Memory & Reports */}
          {tab === 'memory' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Brain className="w-4 h-4 text-fuchsia-400" /> Project Memory
                </h3>
                {canEdit && (
                  <form onSubmit={handleAddMemory} className="space-y-2">
                    <input
                      value={memoryKey}
                      onChange={(e) => setMemoryKey(e.target.value)}
                      placeholder="Memory key (e.g. architecture_constraint)"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                    />
                    <div className="flex gap-2">
                      <input
                        value={memoryContent}
                        onChange={(e) => setMemoryContent(e.target.value)}
                        placeholder="Store a persistent project decision or context note..."
                        className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                      />
                      <button
                        type="submit"
                        disabled={busy || !memoryContent.trim()}
                        className="rounded-lg bg-fuchsia-600 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Save
                      </button>
                    </div>
                  </form>
                )}
                {project.memories.length === 0 ? (
                  <p className="text-xs text-slate-400">No project memory recorded yet.</p>
                ) : (
                  <div className="space-y-2 max-h-80 overflow-y-auto">
                    {project.memories.map((m) => (
                      <div key={m.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs">
                        <div className="font-semibold text-fuchsia-300">{m.key ?? m.scope}</div>
                        <p className="text-slate-200 mt-1">{m.content}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <FileBarChart2 className="w-4 h-4 text-emerald-400" /> Project Reports
                  </h3>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={handleGenerateProjectReport}
                      className="text-xs text-emerald-400 hover:underline"
                    >
                      + Generate New
                    </button>
                  )}
                </div>
                {project.reports.length === 0 ? (
                  <p className="text-xs text-slate-400">No reports generated for this project yet.</p>
                ) : (
                  <div className="space-y-2">
                    {project.reports.map((r) => (
                      <Link
                        key={r.id}
                        href={`/reports/${encodeURIComponent(r.id)}`}
                        className="block rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs hover:border-emerald-500/40"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white">{r.title}</span>
                          <span className="text-[11px] text-emerald-300">v{r.version} · {r.status}</span>
                        </div>
                        <p className="text-[11px] text-slate-400 line-clamp-2 mt-1">{r.summary}</p>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 5: Team Members & RBAC */}
          {tab === 'team' && (
            <div className="space-y-4">
              {isOwner && (
                <form
                  onSubmit={handleAddMember}
                  className="flex flex-col sm:flex-row gap-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-4"
                >
                  <input
                    type="email"
                    required
                    value={memberEmail}
                    onChange={(e) => setMemberEmail(e.target.value)}
                    placeholder="Organization user email..."
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:text-sm text-white"
                  />
                  <select
                    value={memberRole}
                    onChange={(e) => setMemberRole(e.target.value as 'EDITOR' | 'VIEWER' | 'OWNER')}
                    className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  >
                    <option value="EDITOR">EDITOR (Edit Tasks & Reports)</option>
                    <option value="VIEWER">VIEWER (Read-Only)</option>
                    <option value="OWNER">OWNER (Admin & Members)</option>
                  </select>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-semibold text-white"
                  >
                    Save Member
                  </button>
                </form>
              )}
              <div className="space-y-2">
                {project.members.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3 text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <Users className="w-4 h-4 text-indigo-400" />
                      <div>
                        <p className="font-semibold text-white">{m.user.name || m.user.email}</p>
                        <p className="text-[11px] text-slate-400">{m.user.email}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-indigo-500/15 border border-indigo-500/30 px-2.5 py-0.5 text-[10px] font-semibold text-indigo-300">
                        {m.role}
                      </span>
                      {isOwner && m.userId !== project.ownerId && (
                        <button
                          type="button"
                          onClick={async () => {
                            await removeProjectMember(projectId, m.userId);
                            await loadProject();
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
            </div>
          )}

          {/* TAB 6: Project Activity Timeline */}
          {tab === 'activity' && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-400" /> Audited Workspace Timeline
              </h3>
              {project.activities.length === 0 ? (
                <p className="text-xs text-slate-400">No activity recorded yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {project.activities.map((a) => (
                    <div
                      key={a.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-indigo-300">{a.actorName}</span>{' '}
                        <span className="text-slate-200">{a.summary}</span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                        <Clock className="w-3 h-3" /> {new Date(a.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </ModuleLayout>
  );
}
