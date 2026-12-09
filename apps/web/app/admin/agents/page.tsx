'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  adminSubnav,
  formatDuration,
  statusBadgeClass,
  type RegisteredAgentSpec,
} from '@/lib/agents-ui';
import { AlertCircle, Bot, Plus, RefreshCw, Shield } from 'lucide-react';

export default function AdminAgentsPage() {
  const [agents, setAgents] = useState<RegisteredAgentSpec[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyType, setBusyType] = useState<string | null>(null);

  const loadRegistry = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/agents/catalog', { cache: 'no-store' });
      const raw = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(raw?.detail || raw?.error || `HTTP ${res.status}`);
      } else {
        const data = raw?.data ?? raw;
        setAgents(Array.isArray(data.agents) ? data.agents : []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to reach agent registry');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRegistry();
  }, [loadRegistry]);

  const toggleEnabled = async (agent: RegisteredAgentSpec) => {
    setBusyType(agent.type);
    try {
      const res = await fetch(`/api/agents/registry/${encodeURIComponent(agent.type)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !agent.enabled }),
      });
      if (res.ok) {
        await loadRegistry();
      }
    } finally {
      setBusyType(null);
    }
  };

  return (
    <ModuleLayout
      title="Cluster Agent Registry & Supervision"
      subtitle="Live specialized agent supervision, policy timeouts, permission scopes, and execution telemetry"
      subnav={adminSubnav}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadRegistry()}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <Link
            href="/agents/create"
            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-all shadow flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> Create Custom Agent
          </Link>
        </div>
      }
    >
      <div className="space-y-4">
        {error && (
          <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-xs sm:text-sm text-rose-200 flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              {error}
            </span>
            <button
              type="button"
              onClick={() => void loadRegistry()}
              className="px-3 py-1 rounded-lg bg-rose-500/20 text-xs font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {loading && agents.length === 0 ? (
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-24 rounded-2xl bg-slate-900/50 border border-slate-800 animate-pulse" />
            ))}
          </div>
        ) : (
          agents.map((a) => (
            <div
              key={a.type}
              className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 hover:border-slate-700 transition-all flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span>{a.icon}</span>
                  <h4 className="text-sm font-bold text-white">{a.name}</h4>
                  <span className="font-mono text-[11px] text-indigo-300 bg-indigo-500/10 px-2 py-0.5 rounded border border-indigo-500/20">
                    {a.model_requirements.default_model}
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">v{a.version}</span>
                </div>
                <p className="text-xs text-slate-400 line-clamp-2">{a.responsibility}</p>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 pt-0.5">
                  <span className="inline-flex items-center gap-1">
                    <Bot className="w-3 h-3 text-indigo-400" />
                    Runs: <strong className="text-slate-200">{a.metrics?.total_runs ?? 0}</strong>
                  </span>
                  <span>
                    Latency: <strong className="text-slate-200">{formatDuration(a.metrics?.avg_duration_ms)}</strong>
                  </span>
                  <span>
                    Timeout: <strong className="text-slate-200">{a.policy.timeout_seconds}s</strong> (retries: {a.policy.max_retries})
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Shield className="w-3 h-3 text-emerald-400" />
                    {a.permissions.join(', ')}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 self-start md:self-center shrink-0">
                <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-0.5 rounded-full border ${statusBadgeClass(a.enabled ? 'enabled' : 'disabled')}`}>
                  {a.enabled ? 'Enabled' : 'Disabled'}
                </span>
                <button
                  type="button"
                  disabled={busyType === a.type}
                  onClick={() => void toggleEnabled(a)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700"
                >
                  {busyType === a.type ? '...' : a.enabled ? 'Disable' : 'Enable'}
                </button>
                <Link
                  href={`/agents/${a.type}`}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
                >
                  Inspect
                </Link>
              </div>
            </div>
          ))
        )}
      </div>
    </ModuleLayout>
  );
}
