'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  agentsSubnav,
  formatDuration,
  statusBadgeClass,
  type AgentExecutionRecord,
  type AgentLogRecord,
} from '@/lib/agents-ui';
import { AlertCircle, CheckCircle2, RefreshCw, Search, Terminal } from 'lucide-react';

export default function AgentLogsPage() {
  const [logs, setLogs] = useState<AgentLogRecord[]>([]);
  const [executions, setExecutions] = useState<AgentExecutionRecord[]>([]);
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [logsRes, execRes] = await Promise.all([
        fetch('/api/agents/logs?limit=120', { cache: 'no-store' }),
        fetch('/api/agents/executions?limit=50', { cache: 'no-store' }),
      ]);

      if (!logsRes.ok && !execRes.ok) {
        setError(`Failed to load logs (HTTP ${logsRes.status})`);
      } else {
        if (logsRes.ok) {
          const lBody = await logsRes.json();
          setLogs(Array.isArray(lBody?.logs) ? lBody.logs : []);
        }
        if (execRes.ok) {
          const eBody = await execRes.json();
          setExecutions(Array.isArray(eBody?.executions) ? eBody.executions : []);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to fetch agent execution logs');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (levelFilter !== 'ALL' && entry.level.toUpperCase() !== levelFilter) return false;
      if (!q) return true;
      return (
        entry.agent_type.toLowerCase().includes(q) ||
        entry.event.toLowerCase().includes(q) ||
        entry.message.toLowerCase().includes(q) ||
        String(entry.execution_id || '').toLowerCase().includes(q)
      );
    });
  }, [logs, levelFilter, search]);

  return (
    <ModuleLayout
      title="Agent Execution & Audit Logs"
      subtitle="Live structured execution traces, retries, fallback events, and persisted run statuses"
      subnav={agentsSubnav}
      actions={
        <button
          type="button"
          onClick={() => void loadLogs()}
          className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      }
    >
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="relative w-full sm:max-w-sm">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by agent, event, execution ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white placeholder-slate-500 focus:border-indigo-500 outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {['ALL', 'INFO', 'WARNING', 'ERROR'].map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevelFilter(lvl)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  levelFilter === lvl
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-xs sm:text-sm text-rose-200 flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              {error}
            </span>
            <button
              type="button"
              onClick={() => void loadLogs()}
              className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {loading && logs.length === 0 ? (
          <div className="h-48 rounded-2xl bg-slate-900/50 border border-slate-800 animate-pulse" />
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 rounded-2xl bg-slate-900/50 border border-slate-800 text-center space-y-2">
            <Terminal className="w-8 h-8 text-slate-500 mx-auto" />
            <div className="text-sm font-semibold text-white">No execution logs found</div>
            <p className="text-xs text-slate-400">
              Execute any agent from the Agent Fleet page to stream live structured events here.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto rounded-2xl bg-slate-900/60 border border-slate-800">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-4">Level</th>
                    <th className="py-3 px-4">Agent</th>
                    <th className="py-3 px-4">Event</th>
                    <th className="py-3 px-4">Message</th>
                    <th className="py-3 px-4">Model / Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-xs">
                  {filteredLogs.map((entry, idx) => (
                    <tr key={`${entry.execution_id || 'x'}-${idx}`} className="hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 font-mono text-slate-400 whitespace-nowrap">
                        {entry.timestamp.slice(11, 19)} UTC
                      </td>
                      <td className="py-2.5 px-4">
                        <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${statusBadgeClass(entry.level)}`}>
                          {entry.level}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-indigo-300">{entry.agent_type}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-200">{entry.event}</td>
                      <td className="py-2.5 px-4 text-slate-300 max-w-md truncate">{entry.message}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-400 whitespace-nowrap">
                        {entry.model_used || 'auto'} • {formatDuration(entry.duration_ms)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked Cards */}
            <div className="md:hidden space-y-2.5">
              {filteredLogs.map((entry, idx) => (
                <div key={`m-${idx}`} className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-indigo-300 font-semibold">{entry.agent_type}</span>
                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${statusBadgeClass(entry.level)}`}>
                      {entry.level}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-200">{entry.event}</div>
                  <p className="text-xs text-slate-300">{entry.message}</p>
                  <div className="flex justify-between text-[10px] text-slate-500 font-mono pt-1">
                    <span>{entry.execution_id}</span>
                    <span>{entry.timestamp.slice(11, 19)} UTC</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Recent Executions Strip */}
        {executions.length > 0 && (
          <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Recent Run Outcomes ({executions.length})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {executions.slice(0, 8).map((ex) => (
                <div key={ex.execution_id} className="p-3 rounded-xl bg-slate-950 border border-slate-800/80 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-white">{ex.agent_type}</span>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full border ${statusBadgeClass(ex.status)}`}>
                      {ex.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 truncate">{ex.task}</p>
                  <div className="text-[11px] font-mono text-slate-500">
                    {ex.provider_used}/{ex.model_used} • {formatDuration(ex.duration_ms)} • {ex.tokens_used} tok
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
