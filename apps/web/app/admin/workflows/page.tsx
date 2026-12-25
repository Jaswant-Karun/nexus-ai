"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { ADMIN_SUBNAV } from "@/lib/admin-ui";
import { GitFork, RefreshCw, RotateCcw, Square } from "lucide-react";

interface WorkflowExecutionRow {
  id: string;
  workflowId: string;
  status: string;
  triggerType: string;
  totalNodes: number;
  completedNodes: number;
  failedNodes: number;
  durationMs: number;
  tokensUsed: number;
  costUsd: number;
  error: string | null;
  startedAt: string;
  workflow: { name: string };
  triggeredBy: { name: string; email: string };
}

interface WorkflowRow {
  id: string;
  name: string;
  status: string;
  version: number;
  updatedAt: string;
  _count: { executions: number; schedules: number };
}

export default function AdminWorkflowsPage() {
  const [executions, setExecutions] = useState<WorkflowExecutionRow[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowRow[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(
        `/api/admin/workflows?status=${encodeURIComponent(statusFilter)}`,
        { cache: "no-store" },
      );
      const json = (await res.json()) as {
        success?: boolean;
        data?: { workflows: WorkflowRow[]; executions: WorkflowExecutionRow[] };
        error?: string;
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }
      setWorkflows(json.data.workflows);
      setExecutions(json.data.executions);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load workflows");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const runAction = async (action: "cancel" | "retry", executionId: string) => {
    setBusyId(executionId);
    setError("");
    try {
      const res = await fetch("/api/admin/workflows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, executionId }),
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ModuleLayout
      title="Workflow Monitoring & Execution Control"
      subtitle="Live oversight of workflow definitions, DAG runs, failure recovery, and cancellation"
      subnav={ADMIN_SUBNAV}
      actions={
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="px-3 py-1.5 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
          <Link
            href="/workflows"
            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <GitFork className="w-3.5 h-3.5" /> Workflows Hub
          </Link>
        </div>
      }
    >
      <div className="space-y-5">
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          {["ALL", "RUNNING", "PAUSED_APPROVAL", "COMPLETED", "FAILED", "CANCELLED"].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border ${
                statusFilter === st
                  ? "bg-indigo-600 text-white border-indigo-500"
                  : "bg-slate-900/60 text-slate-400 border-slate-800"
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="space-y-3">
          {executions.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 text-xs text-slate-400">
              No workflow executions found for this filter ({workflows.length} workflow definitions exist).
            </div>
          ) : (
            executions.map((ex) => (
              <div
                key={ex.id}
                className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <GitFork className="w-4 h-4 text-violet-400" />
                    <h4 className="text-sm font-bold text-white">{ex.workflow.name}</h4>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-200">
                      {ex.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 font-mono">
                    {ex.triggeredBy.email} · {ex.completedNodes}/{ex.totalNodes} nodes · {ex.durationMs}ms · {ex.tokensUsed} tokens
                  </p>
                  {ex.error && <p className="text-xs text-rose-400">{ex.error}</p>}
                </div>

                <div className="flex flex-wrap items-center gap-2 self-end sm:self-center">
                  {(ex.status === "RUNNING" || ex.status === "PENDING") && (
                    <button
                      type="button"
                      disabled={busyId === ex.id}
                      onClick={() => void runAction("cancel", ex.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 text-xs font-semibold flex items-center gap-1"
                    >
                      <Square className="w-3 h-3" /> Cancel
                    </button>
                  )}
                  {(ex.status === "FAILED" || ex.status === "CANCELLED") && (
                    <button
                      type="button"
                      disabled={busyId === ex.id}
                      onClick={() => void runAction("retry", ex.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-indigo-600/30 text-indigo-300 text-xs font-semibold flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" /> Retry
                    </button>
                  )}
                  <Link
                    href={`/workflows/${ex.workflowId}`}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-xs font-semibold"
                  >
                    Inspect
                  </Link>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </ModuleLayout>
  );
}
