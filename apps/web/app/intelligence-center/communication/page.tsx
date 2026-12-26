"use client";

import { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { intelligenceSubnav } from "../_subnav";
import { authFetch } from "@/lib/auth-fetch";
import { Activity, Bot, Loader2, RefreshCw, ShieldAlert } from "lucide-react";

interface AgentRecord {
  id?: string;
  agent_type?: string;
  name: string;
  description?: string;
  role?: string;
  enabled?: boolean;
  version?: string;
  capabilities?: string[];
  tools?: string[];
}

interface AgentsHealthResponse {
  status?: string;
  registered_count?: number;
  enabled_count?: number;
  dead_letters_count?: number;
  agents?: AgentRecord[];
}

interface AwseWorkflowSummary {
  workflow_id?: string;
  id?: string;
  task?: string;
  problem?: string;
  domain?: string;
  status?: string;
  created_at?: string;
}

interface BusMessage {
  message_id?: string;
  sender?: string;
  recipient?: string;
  message_type?: string;
  timestamp?: string;
  payload_summary?: string;
}

export default function AgentCommunicationMonitorPage() {
  const [loading, setLoading] = useState(true);
  const [agentsData, setAgentsData] = useState<AgentsHealthResponse | null>(null);
  const [workflows, setWorkflows] = useState<AwseWorkflowSummary[]>([]);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>("");
  const [messages, setMessages] = useState<BusMessage[]>([]);
  const [traceEvents, setTraceEvents] = useState<Record<string, unknown>[]>([]);
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [loadingTrace, setLoadingTrace] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const [agRes, wfRes, execRes] = await Promise.all([
        authFetch("/api/ai/api/v1/agents/health", { credentials: "include", cache: "no-store" }),
        authFetch("/api/ai/api/v1/awse/workflows?limit=20", { credentials: "include", cache: "no-store" }),
        authFetch("/api/orchestration/executions?limit=20", { credentials: "include", cache: "no-store" }),
      ]);
      if (agRes.ok) {
        setAgentsData((await agRes.json()) as AgentsHealthResponse);
      }
      const combined: AwseWorkflowSummary[] = [];
      if (wfRes.ok) {
        const wfJson = (await wfRes.json()) as { workflows?: AwseWorkflowSummary[] } | AwseWorkflowSummary[];
        const list = Array.isArray(wfJson) ? wfJson : (wfJson.workflows ?? []);
        combined.push(...list);
      }
      if (execRes.ok) {
        const execJson = (await execRes.json()) as { data?: Array<{ request_id?: string; problem?: string; domain?: string; status?: string }> } | Array<{ request_id?: string; problem?: string; domain?: string; status?: string }>;
        const execList = Array.isArray(execJson) ? execJson : (execJson.data ?? []);
        for (const ex of execList) {
          const eid = ex.request_id ?? "";
          if (eid && !combined.some((w) => (w.workflow_id ?? w.id) === eid)) {
            combined.push({
              workflow_id: eid,
              problem: ex.problem,
              domain: ex.domain,
              status: ex.status,
            });
          }
        }
      }
      setWorkflows(combined);
      const firstId = combined[0]?.workflow_id ?? combined[0]?.id ?? "";
      if (firstId) setSelectedWorkflowId((prev) => prev || firstId);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (!selectedWorkflowId) return;
    let active = true;
    setLoadingTrace(true);
    Promise.all([
      authFetch(`/api/ai/api/v1/agents/workflows/${encodeURIComponent(selectedWorkflowId)}/messages`, {
        credentials: "include",
        cache: "no-store",
      }).then((r) => (r.ok ? r.json() : null)),
      authFetch(`/api/ai/api/v1/agents/workflows/${encodeURIComponent(selectedWorkflowId)}/trace`, {
        credentials: "include",
        cache: "no-store",
      }).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([msgData, trData]) => {
        if (!active) return;
        const msgList = Array.isArray(msgData) ? msgData : (msgData?.messages ?? []);
        const trList = Array.isArray(trData) ? trData : (trData?.trace ?? trData?.events ?? []);
        setMessages(msgList as BusMessage[]);
        setTraceEvents(trList as Record<string, unknown>[]);
      })
      .finally(() => {
        if (active) setLoadingTrace(false);
      });
    return () => {
      active = false;
    };
  }, [selectedWorkflowId]);

  const filteredMessages = messages.filter((m) =>
    typeFilter === "all" ? true : (m.message_type ?? "").toLowerCase() === typeFilter,
  );

  return (
    <ModuleLayout
      title="Agent Bus & Execution Traces"
      subtitle="Live 13-agent registry, internal typed message bus, and workflow execution trace explorer"
      subnav={intelligenceSubnav}
      actions={
        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-dark-100"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Refresh
        </button>
      }
    >
      <div className="space-y-6">
        {/* Registered Agents */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.08] dark:bg-dark-900/60">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bot className="h-5 w-5 text-cyan-500" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Registered Specialist Agents ({agentsData?.registered_count ?? 0})
              </h2>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-dark-400">
              <span>Enabled: {agentsData?.enabled_count ?? 0}</span>
              <span className="inline-flex items-center gap-1">
                <ShieldAlert className="h-3.5 w-3.5 text-amber-500" />
                Dead Letters: {agentsData?.dead_letters_count ?? 0}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(agentsData?.agents ?? []).map((agent) => {
              const agentKey = agent.id ?? agent.agent_type ?? agent.name;
              const agentDesc = agent.description ?? agent.role;
              return (
              <div
                key={agentKey}
                className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/[0.07] dark:bg-white/[0.02]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    {agent.name || agentKey}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      agent.enabled !== false
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                        : "bg-slate-500/15 text-slate-500"
                    }`}
                  >
                    {agent.enabled !== false ? "Enabled" : "Disabled"}
                  </span>
                </div>
                {agentDesc && (
                  <p className="mt-1 text-xs text-slate-500 dark:text-dark-400">{agentDesc}</p>
                )}
                {agent.capabilities && agent.capabilities.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {agent.capabilities.slice(0, 4).map((cap) => (
                      <span
                        key={cap}
                        className="rounded bg-white px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-white/[0.06] dark:text-dark-300"
                      >
                        {cap}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              );
            })}
          </div>
        </section>

        {/* Workflow Trace & Bus Monitor */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.08] dark:bg-dark-900/60">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-brand-500" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Internal Communication & Trace Explorer
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedWorkflowId}
                onChange={(e) => setSelectedWorkflowId(e.target.value)}
                aria-label="Select workflow execution"
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 dark:border-white/10 dark:bg-dark-950 dark:text-dark-100"
              >
                {workflows.length === 0 ? (
                  <option value="">No AWSE executions yet</option>
                ) : (
                  workflows.map((w) => {
                    const id = w.workflow_id ?? w.id ?? "";
                    const label = (w.task ?? w.problem ?? id).slice(0, 48);
                    return (
                      <option key={id} value={id}>
                        {label} ({w.status ?? "unknown"})
                      </option>
                    );
                  })
                )}
              </select>

              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                aria-label="Filter message type"
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 dark:border-white/10 dark:bg-dark-950 dark:text-dark-100"
              >
                <option value="all">All message types</option>
                <option value="task_request">task_request</option>
                <option value="task_result">task_result</option>
                <option value="validation">validation</option>
                <option value="error">error</option>
              </select>
            </div>
          </div>

          {loadingTrace ? (
            <div className="flex items-center gap-2 py-8 text-xs text-slate-500 dark:text-dark-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading workflow messages and trace...
            </div>
          ) : filteredMessages.length === 0 && traceEvents.length === 0 ? (
            <p className="py-6 text-xs text-slate-500 dark:text-dark-400">
              No bus messages recorded for the selected workflow yet. Run an AWSE task in Problem Understanding to generate live traces.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-dark-400">
                  Bus Messages ({filteredMessages.length})
                </h3>
                <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                  {filteredMessages.map((msg, idx) => (
                    <div
                      key={msg.message_id ?? idx}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-white/[0.07] dark:bg-white/[0.02]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {msg.sender ?? "coordinator"} → {msg.recipient ?? "agent"}
                        </span>
                        <span className="rounded bg-brand-500/15 px-2 py-0.5 text-[10px] font-medium text-brand-500">
                          {msg.message_type ?? "message"}
                        </span>
                      </div>
                      {msg.payload_summary && (
                        <p className="mt-1.5 text-slate-600 dark:text-dark-300">{msg.payload_summary}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-dark-400">
                  Execution Trace Events ({traceEvents.length})
                </h3>
                <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                  {traceEvents.map((ev, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-white/[0.07] dark:bg-white/[0.02]"
                    >
                      <pre className="whitespace-pre-wrap break-words font-mono text-[11px] text-slate-700 dark:text-dark-200">
                        {JSON.stringify(ev, null, 2)}
                      </pre>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </ModuleLayout>
  );
}
