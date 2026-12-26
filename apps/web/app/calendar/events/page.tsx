'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { authFetch } from '@/lib/auth-fetch';
import { Calendar, Clock, RefreshCw, AlertCircle } from 'lucide-react';

const calendarSubnav = [
  { label: 'Calendar Overview', href: '/calendar' },
  { label: 'Event Log', href: '/calendar/events' },
  { label: 'AI Task Planner', href: '/calendar/planner' },
  { label: 'Cron Schedules', href: '/calendar/schedule' },
  { label: 'Task Queue', href: '/calendar/tasks' },
];

interface ScheduleRecord {
  id: string;
  workflowName?: string;
  cronExpression: string;
  nextRunAt: string | null;
  enabled: boolean;
}

export default function CalendarEventsPage() {
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/workflows/schedules');
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: ScheduleRecord[];
        error?: string;
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to load scheduled events (${res.status})`);
      }
      setSchedules(json.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load scheduled events');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  return (
    <ModuleLayout
      title="Scheduled Pipeline Events"
      subtitle="Live workflow schedules from PostgreSQL"
      subnav={calendarSubnav}
      actions={
        <button
          type="button"
          onClick={() => void loadEvents()}
          className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      }
    >
      {error && (
        <div className="mb-4 p-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => void loadEvents()}
            className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-xs text-slate-400">
          Loading scheduled events…
        </div>
      ) : schedules.length === 0 ? (
        <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-xs text-slate-400">
          No scheduled workflow events found. Create a schedule in Workflows → Scheduler.
        </div>
      ) : (
        <div className="space-y-3">
          {schedules.map((ev) => (
            <div
              key={ev.id}
              className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3">
                <Calendar className="w-4 h-4 text-indigo-400 shrink-0" />
                <div>
                  <p className="text-sm font-bold text-white">{ev.workflowName ?? ev.id}</p>
                  <p className="text-xs text-slate-400 font-mono">Cron: {ev.cronExpression}</p>
                </div>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <span className="text-slate-400 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {ev.nextRunAt ? new Date(ev.nextRunAt).toLocaleString() : 'Not scheduled'}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                    ev.enabled ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {ev.enabled ? 'Enabled' : 'Paused'}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </ModuleLayout>
  );
}
