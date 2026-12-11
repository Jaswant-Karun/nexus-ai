'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  createWorkflowSchedule,
  deleteWorkflowSchedule,
  listWorkflows,
  listWorkflowSchedules,
  runDueSchedulesApi,
  updateWorkflowSchedule,
  type SavedWorkflow,
  type WorkflowScheduleRecord,
} from '@/services/workflow.service';
import {
  AlertCircle,
  Calendar,
  Clock,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';

const workflowsSubnav = [
  { label: 'Workflows Hub', href: '/workflows' },
  { label: 'New Workflow', href: '/workflows/create' },
  { label: 'DAG Editor', href: '/workflows/editor' },
  { label: 'Templates', href: '/workflows/templates' },
  { label: 'Live Execution', href: '/workflows/execution' },
  { label: 'Run History', href: '/workflows/history' },
  { label: 'Scheduler', href: '/workflows/scheduler' },
  { label: 'Analytics', href: '/workflows/analytics' },
];

export default function WorkflowSchedulerPage() {
  const router = useRouter();
  const [schedules, setSchedules] = useState<WorkflowScheduleRecord[]>([]);
  const [workflows, setWorkflows] = useState<SavedWorkflow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const [workflowId, setWorkflowId] = useState('');
  const [name, setName] = useState('');
  const [cronExpr, setCronExpr] = useState('0 */3 * * *');
  const [inputJson, setInputJson] = useState('{"topic":"Scheduled telemetry audit"}');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [schList, wfList] = await Promise.all([listWorkflowSchedules(), listWorkflows()]);
      setSchedules(schList);
      setWorkflows(wfList);
      if (!workflowId && wfList.length > 0) {
        setWorkflowId(wfList[0].id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load workflow schedules');
    } finally {
      setLoading(false);
    }
  }, [workflowId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workflowId) {
      setError('Create a saved workflow before scheduling.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const parsedInput = inputJson.trim()
        ? (JSON.parse(inputJson) as Record<string, unknown>)
        : {};
      const created = await createWorkflowSchedule({
        workflowId,
        name: name.trim() || undefined,
        cronExpr: cronExpr.trim(),
        inputPayload: parsedInput,
      });
      setSchedules((prev) => [created, ...prev]);
      setShowCreate(false);
      setName('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create schedule');
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (sch: WorkflowScheduleRecord) => {
    setBusy(true);
    try {
      const updated = await updateWorkflowSchedule(sch.id, { enabled: !sch.enabled });
      setSchedules((prev) => prev.map((s) => (s.id === sch.id ? updated : s)));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to update schedule');
    } finally {
      setBusy(false);
    }
  };

  const handleTriggerNow = async (scheduleId?: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await runDueSchedulesApi(scheduleId);
      await loadAll();
      const firstExec = res.triggered.find((t) => t.executionId)?.executionId;
      if (firstExec) {
        router.push(`/workflows/execution?executionId=${encodeURIComponent(firstExec)}`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to run scheduled workflow');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (scheduleId: string) => {
    setBusy(true);
    try {
      await deleteWorkflowSchedule(scheduleId);
      setSchedules((prev) => prev.filter((s) => s.id !== scheduleId));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to delete schedule');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModuleLayout
      title="Workflow Cron & Job Scheduler"
      subtitle="PostgreSQL-persisted recurring workflow schedules with cron next-run resolution & server triggers"
      subnav={workflowsSubnav}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleTriggerNow()}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> Run Due Now
          </button>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> Schedule Workflow
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {error && (
          <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            {error}
          </div>
        )}

        {showCreate && (
          <form onSubmit={handleCreate} className="p-5 rounded-2xl bg-slate-900/70 border border-indigo-500/30 space-y-4">
            <h3 className="text-sm font-bold text-white">New Recurring Schedule</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Workflow</label>
                <select
                  value={workflowId}
                  onChange={(e) => setWorkflowId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                >
                  {workflows.map((wf) => (
                    <option key={wf.id} value={wf.id}>
                      {wf.name} (v{wf.version})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Schedule Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nightly Audit Run"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">5-Field Cron (UTC)</label>
                <input
                  type="text"
                  required
                  value={cronExpr}
                  onChange={(e) => setCronExpr(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-indigo-300"
                />
              </div>
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Input Payload JSON</label>
              <textarea
                rows={2}
                value={inputJson}
                onChange={(e) => setInputJson(e.target.value)}
                className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-emerald-300"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
              >
                Save Schedule
              </button>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {loading && schedules.length === 0 ? (
          <div className="h-36 rounded-2xl bg-slate-900/50 border border-slate-800 animate-pulse" />
        ) : schedules.length === 0 ? (
          <div className="p-8 rounded-2xl bg-slate-900/50 border border-slate-800 text-center space-y-2">
            <Calendar className="w-8 h-8 text-slate-500 mx-auto" />
            <div className="text-sm font-semibold text-white">No schedules configured</div>
            <p className="text-xs text-slate-400">
              Create a cron schedule to automatically execute any saved NEXUS workflow on a recurring cadence.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {schedules.map((item) => (
              <div
                key={item.id}
                className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-violet-600/20 text-violet-400 flex items-center justify-center shrink-0">
                      <Calendar className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-white truncate">
                        {item.name} · <span className="text-indigo-300">{item.workflow?.name ?? item.workflowId}</span>
                      </h4>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        <span className="font-mono text-xs text-indigo-400 bg-indigo-500/10 px-2 py-0.5 rounded border border-indigo-500/20">
                          {item.cronExpr}
                        </span>
                        <span className="text-xs text-slate-400">{item.humanReadable}</span>
                        <span className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded ${item.enabled ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
                          {item.enabled ? 'Active' : 'Paused'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-400 flex flex-wrap gap-3 pl-10">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Next: {new Date(item.nextRunAt).toLocaleString()}
                    </span>
                    <span>Runs: {item.runCount}</span>
                    {item.lastStatus && <span>Last: {item.lastStatus}</span>}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleTriggerNow(item.id)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1"
                  >
                    <Play className="w-3 h-3 fill-white" /> Trigger Now
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggle(item)}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1"
                  >
                    {item.enabled ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    {item.enabled ? 'Pause' : 'Resume'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDelete(item.id)}
                    aria-label="Delete schedule"
                    className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
