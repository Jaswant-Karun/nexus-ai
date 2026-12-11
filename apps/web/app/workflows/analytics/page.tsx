'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  getWorkflowAnalytics,
  type WorkflowAnalyticsSummary,
} from '@/services/workflow.service';
import {
  AlertCircle,
  Clock,
  Cpu,
  RefreshCw,
  TrendingUp,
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

export default function WorkflowAnalyticsPage() {
  const [data, setData] = useState<WorkflowAnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await getWorkflowAnalytics());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load workflow analytics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  const maxNodeLatency = Math.max(
    ...(data?.nodeLatencyByKind.map((n) => n.avgDurationMs) ?? [1]),
    1,
  );

  return (
    <ModuleLayout
      title="Workflow DAG Analytics & SLA Metrics"
      subtitle="Real execution throughput, per-node-type latency, token usage, and success metrics from PostgreSQL"
      subnav={workflowsSubnav}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadMetrics()}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <Link
            href="/workflows/history"
            className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
          >
            <Clock className="w-3.5 h-3.5" /> View Execution History
          </Link>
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

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="text-xs text-slate-400 mb-1">Total DAG Executions</div>
            <div className="text-2xl font-bold text-white">{data?.totalExecutions ?? 0}</div>
            <div className="text-xs text-indigo-400 mt-1">
              {data?.activeWorkflows ?? 0} active workflows · {data?.activeSchedules ?? 0} schedules
            </div>
          </div>
          <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="text-xs text-slate-400 mb-1">Avg DAG Latency</div>
            <div className="text-2xl font-bold text-white font-mono">
              {data ? `${(data.avgDurationMs / 1000).toFixed(2)}s` : '0.00s'}
            </div>
            <div className="text-xs text-slate-400 mt-1">Measured end-to-end wall duration</div>
          </div>
          <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="text-xs text-slate-400 mb-1">Completion Reliability</div>
            <div className="text-2xl font-bold text-white">{data?.successRate ?? 0}%</div>
            <div className="text-xs text-emerald-400 mt-1 flex items-center gap-1">
              <TrendingUp className="w-3 h-3" /> {data?.completedExecutions ?? 0} ok · {data?.failedExecutions ?? 0} failed
            </div>
          </div>
          <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="text-xs text-slate-400 mb-1">Cumulative Tokens &amp; Cost</div>
            <div className="text-2xl font-bold text-white font-mono">
              ${(data?.totalCostUsd ?? 0).toFixed(4)}
            </div>
            <div className="text-xs text-indigo-400 mt-1">
              {(data?.totalTokens ?? 0).toLocaleString()} tokens across node runs
            </div>
          </div>
        </div>

        <div className="p-6 rounded-2xl bg-slate-900/40 border border-slate-800 space-y-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Cpu className="w-4 h-4 text-indigo-400" /> Avg Node Latency by Node Type
          </h3>

          {!data || data.nodeLatencyByKind.length === 0 ? (
            <p className="text-xs text-slate-400">
              No workflow node executions recorded yet. Execute a workflow DAG to collect real telemetry.
            </p>
          ) : (
            <div className="space-y-4 pt-2">
              {data.nodeLatencyByKind.map((item) => {
                const pct = Math.max(4, Math.round((item.avgDurationMs / maxNodeLatency) * 100));
                return (
                  <div key={item.nodeKind}>
                    <div className="flex flex-wrap justify-between text-xs mb-1.5 gap-2">
                      <span className="text-slate-200 font-medium uppercase font-mono">
                        {item.nodeKind} ({item.count} runs)
                      </span>
                      <span className="text-amber-300 font-mono">
                        {item.avgDurationMs}ms avg · {item.totalTokens.toLocaleString()} tokens
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                      <div className="bg-indigo-500 h-full transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </ModuleLayout>
  );
}
