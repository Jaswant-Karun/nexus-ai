'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  agentsSubnav,
  formatDuration,
  statusBadgeClass,
  type RegisteredAgentSpec,
} from '@/lib/agents-ui';
import { Activity, AlertCircle, BarChart3, Clock, Coins, RefreshCw, Zap } from 'lucide-react';

interface RegistryResp {
  agents?: RegisteredAgentSpec[];
  summary_metrics?: {
    total_executions?: number;
    success_rate?: number;
  };
}

export default function AgentPerformancePage() {
  const [agents, setAgents] = useState<RegisteredAgentSpec[]>([]);
  const [summary, setSummary] = useState({ total_executions: 0, success_rate: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/agents/catalog', { cache: 'no-store' });
      const raw = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(raw?.detail || raw?.error || `HTTP ${res.status}`);
      } else {
        const data: RegistryResp = raw?.data ?? raw;
        setAgents(Array.isArray(data.agents) ? data.agents : []);
        setSummary({
          total_executions: data.summary_metrics?.total_executions ?? 0,
          success_rate: data.summary_metrics?.success_rate ?? 0,
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to fetch performance telemetry');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  const totals = useMemo(() => {
    const tokens = agents.reduce((acc, a) => acc + (a.metrics?.total_tokens ?? 0), 0);
    const cost = agents.reduce((acc, a) => acc + (a.metrics?.total_cost_usd ?? 0), 0);
    const activeWithRuns = agents.filter((a) => (a.metrics?.total_runs ?? 0) > 0);
    const avgLatency =
      activeWithRuns.length > 0
        ? activeWithRuns.reduce((acc, a) => acc + (a.metrics?.avg_duration_ms ?? 0), 0) / activeWithRuns.length
        : 0;
    return { tokens, cost, avgLatency };
  }, [agents]);

  const sorted = useMemo(
    () => [...agents].sort((a, b) => (b.metrics?.total_runs ?? 0) - (a.metrics?.total_runs ?? 0)),
    [agents],
  );

  return (
    <ModuleLayout
      title="Agent Fleet Performance & Cost Telemetry"
      subtitle="Real persisted latency, token burn, completion rates, and cost per specialized worker"
      subnav={agentsSubnav}
      actions={
        <button
          type="button"
          onClick={() => void loadMetrics()}
          className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      }
    >
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <Activity className="w-3.5 h-3.5 text-indigo-400" /> Total Executions
            </div>
            <div className="text-xl sm:text-2xl font-bold text-white mt-1">
              {summary.total_executions.toLocaleString()}
            </div>
          </div>

          <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <BarChart3 className="w-3.5 h-3.5 text-emerald-400" /> Success Rate
            </div>
            <div className="text-xl sm:text-2xl font-bold text-emerald-400 mt-1">
              {summary.total_executions > 0 ? `${summary.success_rate}%` : '—'}
            </div>
          </div>

          <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <Clock className="w-3.5 h-3.5 text-cyan-400" /> Mean Latency
            </div>
            <div className="text-xl sm:text-2xl font-bold text-white mt-1">
              {formatDuration(totals.avgLatency)}
            </div>
          </div>

          <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <Coins className="w-3.5 h-3.5 text-amber-400" /> Tokens / Est. Cost
            </div>
            <div className="text-xl sm:text-2xl font-bold text-white mt-1">
              {totals.tokens.toLocaleString()}
              <span className="text-xs font-normal text-slate-400 ml-1.5">
                (${totals.cost.toFixed(4)})
              </span>
            </div>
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
              onClick={() => void loadMetrics()}
              className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {loading && agents.length === 0 ? (
          <div className="h-64 rounded-2xl bg-slate-900/50 border border-slate-800 animate-pulse" />
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto rounded-2xl bg-slate-900/60 border border-slate-800">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-4">Specialist</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Model</th>
                    <th className="py-3 px-4 text-right">Runs</th>
                    <th className="py-3 px-4 text-right">Success Rate</th>
                    <th className="py-3 px-4 text-right">Avg Duration</th>
                    <th className="py-3 px-4 text-right">Tokens</th>
                    <th className="py-3 px-4 text-right">Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-xs">
                  {sorted.map((a) => (
                    <tr key={a.type} className="hover:bg-slate-800/30">
                      <td className="py-3 px-4">
                        <Link href={`/agents/${a.type}`} className="font-semibold text-white hover:text-indigo-300 flex items-center gap-2">
                          <span>{a.icon}</span>
                          <span>{a.name}</span>
                        </Link>
                      </td>
                      <td className="py-3 px-4">
                        <span className={`text-[10px] px-2 py-0.5 rounded-full border ${statusBadgeClass(a.enabled ? 'enabled' : 'disabled')}`}>
                          {a.enabled ? 'Enabled' : 'Disabled'}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-indigo-300">{a.model_requirements.default_model}</td>
                      <td className="py-3 px-4 text-right font-semibold text-white">{a.metrics?.total_runs ?? 0}</td>
                      <td className="py-3 px-4 text-right text-emerald-400">
                        {(a.metrics?.total_runs ?? 0) > 0 ? `${a.metrics.success_rate}%` : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-300">
                        {(a.metrics?.total_runs ?? 0) > 0 ? formatDuration(a.metrics.avg_duration_ms) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-300">
                        {(a.metrics?.total_tokens ?? 0).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-400">
                        ${(a.metrics?.total_cost_usd ?? 0).toFixed(4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden space-y-3">
              {sorted.map((a) => (
                <Link
                  key={`mob-${a.type}`}
                  href={`/agents/${a.type}`}
                  className="block p-4 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span>{a.icon}</span>
                      <span className="text-sm font-bold text-white truncate">{a.name}</span>
                    </div>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full border shrink-0 ${statusBadgeClass(a.enabled ? 'enabled' : 'disabled')}`}>
                      {a.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                    <div>
                      <div className="text-[10px] text-slate-500">Runs</div>
                      <div className="font-semibold text-white">{a.metrics?.total_runs ?? 0}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Success</div>
                      <div className="font-semibold text-emerald-400">
                        {(a.metrics?.total_runs ?? 0) > 0 ? `${a.metrics.success_rate}%` : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Avg Latency</div>
                      <div className="font-semibold text-slate-300">
                        {(a.metrics?.total_runs ?? 0) > 0 ? formatDuration(a.metrics.avg_duration_ms) : '—'}
                      </div>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </>
        )}

        <div className="p-4 rounded-2xl bg-slate-900/40 border border-slate-800/80 flex items-center gap-2 text-xs text-slate-400">
          <Zap className="w-4 h-4 text-indigo-400 shrink-0" />
          Telemetry updates automatically after every `/api/agents/run` execution and persists across restarts.
        </div>
      </div>
    </ModuleLayout>
  );
}
