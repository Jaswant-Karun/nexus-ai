'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  agentsSubnav,
  formatDuration,
  statusBadgeClass,
  type AgentExecutionRecord,
  type CustomDbAgent,
  type RegisteredAgentSpec,
} from '@/lib/agents-ui';
import {
  AlertCircle,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Edit,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';

interface RegistryPayload {
  active_provider?: string;
  active_model?: string;
  total?: number;
  agents?: RegisteredAgentSpec[];
  summary_metrics?: {
    total_executions?: number;
    success_rate?: number;
  };
}

export default function AgentsPage() {
  const [specialists, setSpecialists] = useState<RegisteredAgentSpec[]>([]);
  const [customAgents, setCustomAgents] = useState<CustomDbAgent[]>([]);
  const [activeProvider, setActiveProvider] = useState<string>('auto');
  const [activeModel, setActiveModel] = useState<string>('auto');
  const [summaryMetrics, setSummaryMetrics] = useState<{ total_executions: number; success_rate: number }>({
    total_executions: 0,
    success_rate: 0,
  });

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [togglingType, setTogglingType] = useState<string | null>(null);

  const [runnerAgent, setRunnerAgent] = useState<RegisteredAgentSpec | null>(null);
  const [taskInput, setTaskInput] = useState('');
  const [contextInput, setContextInput] = useState('');
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [runResult, setRunResult] = useState<AgentExecutionRecord | null>(null);

  const loadAgents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [catRes, dbRes] = await Promise.allSettled([
        fetch('/api/agents/catalog', { cache: 'no-store' }),
        fetch('/api/agents', { cache: 'no-store' }),
      ]);

      let gotCatalog = false;
      if (catRes.status === 'fulfilled' && catRes.value.ok) {
        const raw = await catRes.value.json();
        const data: RegistryPayload = raw?.data ?? raw;
        setSpecialists(Array.isArray(data.agents) ? data.agents : []);
        setActiveProvider(data.active_provider || 'auto');
        setActiveModel(data.active_model || 'auto');
        setSummaryMetrics({
          total_executions: data.summary_metrics?.total_executions ?? 0,
          success_rate: data.summary_metrics?.success_rate ?? 0,
        });
        gotCatalog = true;
      }

      if (dbRes.status === 'fulfilled' && dbRes.value.ok) {
        const rawDb = await dbRes.value.json();
        setCustomAgents(Array.isArray(rawDb?.data) ? rawDb.data : []);
      }

      if (!gotCatalog) {
        const msg =
          catRes.status === 'fulfilled'
            ? (await catRes.value.json().catch(() => ({})))?.error || `HTTP ${catRes.value.status}`
            : 'Unable to reach specialist agent registry';
        setError(msg);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load agent registry');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAgents();
  }, [loadAgents]);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    specialists.forEach((a) => {
      if (a.category) set.add(a.category);
    });
    return Array.from(set);
  }, [specialists]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return specialists.filter((a) => {
      if (category !== 'All' && a.category !== category) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.type.toLowerCase().includes(q) ||
        a.responsibility.toLowerCase().includes(q) ||
        a.tools.some((t) => t.name.toLowerCase().includes(q))
      );
    });
  }, [specialists, category, search]);

  const enabledCount = useMemo(() => specialists.filter((a) => a.enabled).length, [specialists]);
  const avgDurationMs = useMemo(() => {
    const withRuns = specialists.filter((a) => (a.metrics?.total_runs ?? 0) > 0);
    if (withRuns.length === 0) return 0;
    return withRuns.reduce((sum, a) => sum + (a.metrics?.avg_duration_ms ?? 0), 0) / withRuns.length;
  }, [specialists]);

  const handleToggleEnabled = async (agent: RegisteredAgentSpec) => {
    setTogglingType(agent.type);
    try {
      const res = await fetch(`/api/agents/registry/${encodeURIComponent(agent.type)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !agent.enabled }),
      });
      if (res.ok) {
        const body = await res.json();
        const updated = body?.agent ?? body?.data?.agent;
        if (updated) {
          setSpecialists((prev) =>
            prev.map((a) => (a.type === agent.type ? { ...a, ...updated, metrics: a.metrics } : a)),
          );
        } else {
          await loadAgents();
        }
      }
    } finally {
      setTogglingType(null);
    }
  };

  const openRunner = (agent: RegisteredAgentSpec) => {
    setRunnerAgent(agent);
    setTaskInput(agent.example_task || '');
    setContextInput('');
    setRunError(null);
    setRunResult(null);
  };

  const executeAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!runnerAgent || !taskInput.trim()) return;
    setRunning(true);
    setRunError(null);
    setRunResult(null);
    try {
      const res = await fetch('/api/agents/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agent_type: runnerAgent.type,
          task: taskInput.trim(),
          context: contextInput.trim(),
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRunError(payload?.detail || payload?.error || `Execution failed (HTTP ${res.status})`);
      } else {
        setRunResult(payload as AgentExecutionRecord);
        void loadAgents();
      }
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Network error running agent');
    } finally {
      setRunning(false);
    }
  };

  return (
    <ModuleLayout
      title="Specialized AI Agent Registry"
      subtitle="Live fleet of 13 domain specialists, tool permissions, and workspace agent definitions"
      subnav={agentsSubnav}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAgents()}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-all flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <Link
            href="/agents/marketplace"
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-all flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5 text-indigo-400" /> Marketplace
          </Link>
          <Link
            href="/agents/create"
            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-all shadow-md shadow-indigo-600/30 flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> Create Custom Agent
          </Link>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Live Registry Overview */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="text-xs text-slate-400 mb-1">Registered Specialists</div>
            <div className="text-xl sm:text-2xl font-bold text-white">
              {enabledCount} Enabled / {specialists.length} Total
            </div>
            <div className="text-xs text-emerald-400 mt-1 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                Active Gateway: {activeProvider} ({activeModel})
              </span>
            </div>
          </div>

          <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="text-xs text-slate-400 mb-1">Persisted Agent Executions</div>
            <div className="text-xl sm:text-2xl font-bold text-white">
              {summaryMetrics.total_executions.toLocaleString()} Runs
            </div>
            <div className="text-xs text-indigo-400 mt-1">
              Mean latency: {formatDuration(avgDurationMs)}
            </div>
          </div>

          <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="text-xs text-slate-400 mb-1">Verified Completion Rate</div>
            <div className="text-xl sm:text-2xl font-bold text-white">
              {summaryMetrics.total_executions > 0 ? `${summaryMetrics.success_rate}%` : 'No runs yet'}
            </div>
            <div className="text-xs text-slate-400 mt-1">
              Workspace custom agents: {customAgents.length}
            </div>
          </div>
        </div>

        {/* Search + Category Pills */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="relative w-full lg:max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Filter specialists by name, tool, or responsibility..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  category === cat
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Error / Loading / Empty states */}
        {error && (
          <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs sm:text-sm">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadAgents()}
              className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold self-start sm:self-center"
            >
              Retry
            </button>
          </div>
        )}

        {loading && specialists.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-56 rounded-2xl bg-slate-900/50 border border-slate-800 animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 rounded-2xl bg-slate-900/50 border border-slate-800 text-center space-y-2">
            <Bot className="w-8 h-8 text-slate-500 mx-auto" />
            <div className="text-sm font-semibold text-white">No matching agents found</div>
            <p className="text-xs text-slate-400">Try clearing your search query or switching categories.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {filtered.map((agent) => (
              <div
                key={agent.type}
                className="p-5 sm:p-6 rounded-2xl bg-slate-900/60 border border-slate-800/90 hover:border-slate-700 transition-all flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-lg shrink-0">
                        {agent.icon}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-white truncate">{agent.name}</h3>
                          <span className="text-[10px] font-mono text-slate-400 bg-slate-800 px-1.5 py-0.5 rounded">
                            v{agent.version}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span className="font-mono text-[11px] text-indigo-300 bg-indigo-500/10 px-2 py-0.5 rounded border border-indigo-500/20">
                            {agent.model_requirements.default_model}
                          </span>
                          <span className="text-[11px] text-slate-400 bg-slate-800/80 px-2 py-0.5 rounded">
                            {agent.category}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border ${statusBadgeClass(
                              agent.enabled ? 'enabled' : 'disabled',
                            )}`}
                          >
                            {agent.enabled ? 'Enabled' : 'Disabled'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={togglingType === agent.type}
                      onClick={() => void handleToggleEnabled(agent)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors shrink-0 ${
                        agent.enabled
                          ? 'bg-slate-800 hover:bg-amber-950/60 text-slate-300 border-slate-700'
                          : 'bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border-emerald-500/30'
                      }`}
                    >
                      {togglingType === agent.type ? '...' : agent.enabled ? 'Disable' : 'Enable'}
                    </button>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">{agent.responsibility}</p>

                  {/* Tools & Permissions */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {agent.tools.map((tool) => (
                      <span
                        key={tool.name}
                        title={tool.description}
                        className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700"
                      >
                        <Wrench className="w-2.5 h-2.5 text-indigo-400" />
                        {tool.name}
                      </span>
                    ))}
                    <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-slate-950 text-slate-400 border border-slate-800">
                      <Shield className="w-2.5 h-2.5 text-emerald-400" />
                      {agent.permissions.length} perms
                    </span>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="pt-3 border-t border-slate-800/80 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <div className="text-[10px] text-slate-500">Runs</div>
                      <div className="font-semibold text-white">{agent.metrics?.total_runs ?? 0}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Success Rate</div>
                      <div className="font-semibold text-emerald-400">
                        {(agent.metrics?.total_runs ?? 0) > 0 ? `${agent.metrics.success_rate}%` : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Avg Latency</div>
                      <div className="font-semibold text-slate-200">
                        {(agent.metrics?.total_runs ?? 0) > 0 ? formatDuration(agent.metrics.avg_duration_ms) : '—'}
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/agents/edit/${agent.type}`}
                        className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                        title="Configure Policy"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </Link>
                      <Link
                        href={`/agents/${agent.type}`}
                        className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-indigo-600 text-slate-200 hover:text-white text-xs font-semibold transition-all flex items-center gap-1"
                      >
                        Inspect <ArrowUpRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>

                    <button
                      type="button"
                      disabled={!agent.enabled}
                      onClick={() => openRunner(agent)}
                      className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-semibold transition-all shadow flex items-center gap-1.5"
                    >
                      <Play className="w-3 h-3 fill-white" /> Execute
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Custom Org Agents from PostgreSQL */}
        {customAgents.length > 0 && (
          <div className="space-y-3 pt-2">
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">
              Workspace Custom Agents ({customAgents.length})
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {customAgents.map((c) => (
                <div
                  key={c.id}
                  className="p-4 rounded-2xl bg-slate-900/50 border border-slate-800 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">{c.name}</div>
                    <div className="text-xs text-slate-400 truncate mt-0.5">{c.description}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      href={`/agents/edit/${c.id}`}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                    >
                      Edit
                    </Link>
                    <Link
                      href={`/agents/${c.id}`}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
                    >
                      Open
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Live Quick Execute Drawer/Modal */}
      {runnerAgent && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-2xl max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-slate-950 border border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-xl">{runnerAgent.icon}</span>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-white truncate">Run {runnerAgent.name}</h3>
                  <p className="text-xs text-slate-400 truncate">
                    Model: {runnerAgent.model_requirements.default_model} • Timeout: {runnerAgent.policy.timeout_seconds}s
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRunnerAgent(null)}
                className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={executeAgent} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1">Task / Prompt</label>
                <textarea
                  rows={3}
                  required
                  value={taskInput}
                  onChange={(e) => setTaskInput(e.target.value)}
                  className="w-full p-3 bg-slate-900 border border-slate-800 rounded-xl text-xs sm:text-sm text-white focus:border-indigo-500 outline-none"
                  placeholder="Enter task for the agent..."
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1">Optional Context</label>
                <textarea
                  rows={2}
                  value={contextInput}
                  onChange={(e) => setContextInput(e.target.value)}
                  className="w-full p-3 bg-slate-900 border border-slate-800 rounded-xl text-xs sm:text-sm text-white focus:border-indigo-500 outline-none"
                  placeholder="Constraints, reference data, or background notes..."
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRunnerAgent(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={running}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  {running ? 'Executing...' : 'Run Agent'}
                </button>
              </div>
            </form>

            {runError && (
              <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-xs text-rose-200">
                {runError}
              </div>
            )}

            {runResult && (
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                  <span className="font-mono text-emerald-400">
                    {runResult.provider_used} / {runResult.model_used}
                  </span>
                  <span>
                    {formatDuration(runResult.duration_ms)} • {runResult.tokens_used} tokens
                  </span>
                </div>
                <pre className="whitespace-pre-wrap text-xs text-slate-200 leading-relaxed max-h-64 overflow-y-auto">
                  {runResult.answer || JSON.stringify(runResult.data, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </ModuleLayout>
  );
}
