'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  agentsSubnav,
  formatDuration,
  statusBadgeClass,
  type AgentExecutionRecord,
  type AgentMetricsInfo,
  type CustomDbAgent,
  type RegisteredAgentSpec,
} from '@/lib/agents-ui';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Cpu,
  Edit,
  Play,
  RefreshCw,
  Shield,
  Wrench,
} from 'lucide-react';

export default function AgentDetailsPage() {
  const params = useParams();
  const id = String(params?.id || '').trim();

  const [spec, setSpec] = useState<RegisteredAgentSpec | null>(null);
  const [customAgent, setCustomAgent] = useState<CustomDbAgent | null>(null);
  const [metrics, setMetrics] = useState<AgentMetricsInfo | null>(null);
  const [executions, setExecutions] = useState<AgentExecutionRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [task, setTask] = useState('');
  const [context, setContext] = useState('');
  const [documentsText, setDocumentsText] = useState('');
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<AgentExecutionRecord | null>(null);

  const loadDetail = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const regRes = await fetch(`/api/agents/registry/${encodeURIComponent(id)}`, { cache: 'no-store' });
      if (regRes.ok) {
        const body = await regRes.json();
        const agentSpec: RegisteredAgentSpec | null = body?.agent ?? body?.data?.agent ?? null;
        if (agentSpec) {
          setSpec(agentSpec);
          setMetrics(body?.metrics ?? agentSpec.metrics ?? null);
          setExecutions(Array.isArray(body?.recent_executions) ? body.recent_executions : []);
          setTask((prev) => prev || agentSpec.example_task || '');
          setCustomAgent(null);
          setLoading(false);
          return;
        }
      }

      const dbRes = await fetch(`/api/agents/${encodeURIComponent(id)}`, { cache: 'no-store' });
      if (dbRes.ok) {
        const dbBody = await dbRes.json();
        if (dbBody?.data) {
          setCustomAgent(dbBody.data as CustomDbAgent);
          setSpec(null);
          setLoading(false);
          return;
        }
      }

      setError(`Agent '${id}' could not be loaded or is not registered.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load agent details');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!spec || !task.trim()) return;
    setRunning(true);
    setRunError(null);
    setLatestResult(null);
    try {
      const documents = documentsText
        .split('\n---\n')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch('/api/agents/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agent_type: spec.type,
          task: task.trim(),
          context: context.trim(),
          documents,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRunError(payload?.detail || payload?.error || `Execution failed (HTTP ${res.status})`);
      } else {
        setLatestResult(payload as AgentExecutionRecord);
        void loadDetail();
      }
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setRunning(false);
    }
  };

  const title = spec ? `${spec.icon} ${spec.name}` : customAgent?.name || 'Agent Details';
  const subtitle = spec
    ? spec.responsibility
    : customAgent?.description || 'Inspect capabilities, policy configuration, and recent execution logs';

  return (
    <ModuleLayout
      title={title}
      subtitle={subtitle}
      subnav={agentsSubnav}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/agents"
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Fleet
          </Link>
          <button
            type="button"
            onClick={() => void loadDetail()}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <Link
            href={`/agents/edit/${encodeURIComponent(id)}`}
            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Edit className="w-3.5 h-3.5" /> Configure
          </Link>
        </div>
      }
    >
      {loading && !spec && !customAgent ? (
        <div className="space-y-4">
          <div className="h-32 rounded-2xl bg-slate-900/50 border border-slate-800 animate-pulse" />
          <div className="h-64 rounded-2xl bg-slate-900/50 border border-slate-800 animate-pulse" />
        </div>
      ) : error ? (
        <div className="p-6 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadDetail()}
            className="px-3.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold"
          >
            Retry
          </button>
        </div>
      ) : spec ? (
        <div className="space-y-6">
          {/* Telemetry Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
              <div className="text-[11px] text-slate-400">Registry Status</div>
              <div className="mt-1 flex items-center gap-2">
                <span
                  className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${statusBadgeClass(
                    spec.enabled ? 'enabled' : 'disabled',
                  )}`}
                >
                  {spec.enabled ? 'Enabled' : 'Disabled'}
                </span>
                <span className="text-xs font-mono text-slate-400">v{spec.version}</span>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
              <div className="text-[11px] text-slate-400">Total Runs / Success</div>
              <div className="text-lg sm:text-xl font-bold text-white mt-0.5">
                {metrics?.total_runs ?? 0}{' '}
                <span className="text-xs font-normal text-emerald-400">
                  ({(metrics?.total_runs ?? 0) > 0 ? `${metrics?.success_rate}%` : '—'})
                </span>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
              <div className="text-[11px] text-slate-400">Avg Duration</div>
              <div className="text-lg sm:text-xl font-bold text-white mt-0.5">
                {formatDuration(metrics?.avg_duration_ms)}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
              <div className="text-[11px] text-slate-400">Total Tokens / Cost</div>
              <div className="text-lg sm:text-xl font-bold text-white mt-0.5">
                {(metrics?.total_tokens ?? 0).toLocaleString()}
                <span className="text-xs font-normal text-slate-400 ml-1.5">
                  (${(metrics?.total_cost_usd ?? 0).toFixed(4)})
                </span>
              </div>
            </div>
          </div>

          {/* Specification + Live Runner */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Spec column */}
            <div className="space-y-4">
              <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-indigo-400" /> Model &amp; Policy
                </h3>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Default Model</span>
                    <span className="font-mono text-indigo-300">{spec.model_requirements.default_model}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Task Routing Type</span>
                    <span className="font-mono text-slate-200">{spec.model_requirements.preferred_task_type}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Temperature</span>
                    <span className="font-mono text-slate-200">{spec.temperature}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Timeout / Retries</span>
                    <span className="font-mono text-slate-200">
                      {spec.policy.timeout_seconds}s / {spec.policy.max_retries}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Failure Isolation</span>
                    <span className="text-emerald-400 font-semibold">
                      {spec.policy.isolate_failures ? 'Isolated' : 'Strict'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-indigo-400" /> Tools ({spec.tools.length})
                </h3>
                <div className="space-y-2">
                  {spec.tools.map((t) => (
                    <div key={t.name} className="p-2.5 rounded-xl bg-slate-950 border border-slate-800/80 text-xs">
                      <div className="font-mono font-semibold text-indigo-300">{t.name}</div>
                      <div className="text-slate-400 mt-0.5">{t.description}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-2.5">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-emerald-400" /> Required Permissions
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {spec.permissions.map((perm) => (
                    <span
                      key={perm}
                      className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-950 text-slate-300 border border-slate-800"
                    >
                      {perm}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Live Runner + History */}
            <div className="lg:col-span-2 space-y-6">
              <form onSubmit={handleRun} className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Play className="w-4 h-4 text-indigo-400" /> Live Agent Execution
                  </h3>
                  <span className="text-[11px] text-slate-400">Backed by FastAPI AI Service</span>
                </div>

                <div>
                  <label className="text-xs text-slate-300 block mb-1">Task / Prompt</label>
                  <textarea
                    rows={3}
                    required
                    value={task}
                    onChange={(e) => setTask(e.target.value)}
                    className="w-full p-3 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white focus:border-indigo-500 outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-slate-300 block mb-1">Context (optional)</label>
                    <textarea
                      rows={2}
                      value={context}
                      onChange={(e) => setContext(e.target.value)}
                      placeholder="Context or constraints..."
                      className="w-full p-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:border-indigo-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-300 block mb-1">
                      Documents (separate with --- on a new line)
                    </label>
                    <textarea
                      rows={2}
                      value={documentsText}
                      onChange={(e) => setDocumentsText(e.target.value)}
                      placeholder="Doc 1 text..."
                      className="w-full p-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:border-indigo-500 outline-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={running || !spec.enabled}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Play className="w-3.5 h-3.5 fill-white" />
                    {running ? 'Running...' : 'Execute Agent'}
                  </button>
                </div>

                {runError && (
                  <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-xs text-rose-200">
                    {runError}
                  </div>
                )}

                {latestResult && (
                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" /> {latestResult.execution_id}
                      </span>
                      <span className="font-mono">
                        {latestResult.provider_used}/{latestResult.model_used} • {formatDuration(latestResult.duration_ms)} •{' '}
                        {latestResult.tokens_used} tokens
                      </span>
                    </div>
                    <pre className="whitespace-pre-wrap text-xs text-slate-200 max-h-72 overflow-y-auto">
                      {latestResult.answer || JSON.stringify(latestResult.data, null, 2)}
                    </pre>
                  </div>
                )}
              </form>

              {/* Recent Executions */}
              <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Clock className="w-4 h-4 text-indigo-400" /> Recent Persisted Executions
                  </h3>
                  <Link href="/agents/logs" className="text-xs text-indigo-400 hover:underline">
                    View Full Audit Logs
                  </Link>
                </div>

                {executions.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">
                    No executions recorded for this agent yet. Run a test above to generate telemetry.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {executions.map((ex) => (
                      <div key={ex.execution_id} className="p-3 rounded-xl bg-slate-950 border border-slate-800/80 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-[11px] text-indigo-300">{ex.execution_id}</span>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${statusBadgeClass(ex.status)}`}>
                              {ex.status}
                            </span>
                            <span className="text-[11px] text-slate-400 font-mono">
                              {ex.model_used || 'auto'} • {formatDuration(ex.duration_ms)} • {ex.tokens_used} tok
                            </span>
                          </div>
                        </div>
                        <p className="text-xs text-slate-200 line-clamp-2">{ex.task}</p>
                        {ex.error && <p className="text-[11px] text-rose-300">{ex.error}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : customAgent ? (
        <div className="p-6 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-white">{customAgent.name}</h3>
            <span className={`text-xs px-2.5 py-0.5 rounded-full border ${statusBadgeClass(customAgent.status)}`}>
              {customAgent.status}
            </span>
          </div>
          <p className="text-sm text-slate-300">{customAgent.description}</p>
          <pre className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300 overflow-x-auto">
            {JSON.stringify(customAgent.config || {}, null, 2)}
          </pre>
        </div>
      ) : null}
    </ModuleLayout>
  );
}
