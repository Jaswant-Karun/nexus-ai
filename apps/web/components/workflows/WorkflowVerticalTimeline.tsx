"use client";

import React, { useState } from "react";
import type { DagEdge, DagNode } from "@/lib/workflow-schemas";
import type { WorkflowNodeExecutionRecord } from "@/services/workflow.service";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  AlertCircle,
  PauseCircle,
  SkipForward,
  Play,
  XCircle,
} from "lucide-react";

interface WorkflowVerticalTimelineProps {
  nodes: DagNode[];
  edges: DagEdge[];
  nodeExecutions?: WorkflowNodeExecutionRecord[];
  selectedNodeId?: string | null;
  onSelectNode?: (node: DagNode) => void;
  onApprove?: (decision: "approve" | "reject", note?: string) => void;
  busyApproval?: boolean;
}

function statusMeta(status?: string) {
  switch (status) {
    case "COMPLETED":
      return {
        badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
        icon: <CheckCircle2 className="w-4 h-4 text-emerald-400" />,
      };
    case "RUNNING":
      return {
        badge: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
        icon: <Play className="w-4 h-4 text-cyan-400 animate-pulse" />,
      };
    case "WAITING_APPROVAL":
      return {
        badge: "bg-amber-500/15 text-amber-300 border-amber-500/30",
        icon: <PauseCircle className="w-4 h-4 text-amber-400" />,
      };
    case "FAILED":
      return {
        badge: "bg-rose-500/15 text-rose-300 border-rose-500/30",
        icon: <AlertCircle className="w-4 h-4 text-rose-400" />,
      };
    case "SKIPPED":
      return {
        badge: "bg-slate-700/60 text-slate-300 border-slate-600/50",
        icon: <SkipForward className="w-4 h-4 text-slate-400" />,
      };
    case "CANCELLED":
      return {
        badge: "bg-slate-800 text-slate-400 border-slate-700",
        icon: <XCircle className="w-4 h-4 text-slate-400" />,
      };
    default:
      return {
        badge: "bg-slate-800/80 text-slate-300 border-slate-700",
        icon: <Clock className="w-4 h-4 text-slate-400" />,
      };
  }
}

export default function WorkflowVerticalTimeline({
  nodes,
  edges,
  nodeExecutions = [],
  selectedNodeId,
  onSelectNode,
  onApprove,
  busyApproval = false,
}: WorkflowVerticalTimelineProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [approvalNote, setApprovalNote] = useState("");

  const execByNode = new Map(nodeExecutions.map((n) => [n.nodeId, n]));
  const incomingMap = new Map<string, DagEdge[]>();
  const outgoingMap = new Map<string, DagEdge[]>();
  for (const n of nodes) {
    incomingMap.set(n.id, []);
    outgoingMap.set(n.id, []);
  }
  for (const e of edges) {
    incomingMap.get(e.target)?.push(e);
    outgoingMap.get(e.source)?.push(e);
  }

  return (
    <div className="space-y-3">
      {nodes.map((node, index) => {
        const exec = execByNode.get(node.id);
        const meta = statusMeta(exec?.status);
        const isExpanded = Boolean(expanded[node.id]);
        const isSelected = selectedNodeId === node.id;
        const inc = incomingMap.get(node.id) ?? [];
        const out = outgoingMap.get(node.id) ?? [];

        return (
          <div
            key={node.id}
            className={`rounded-2xl border p-4 transition-all ${
              isSelected
                ? "border-indigo-500/70 bg-indigo-950/20"
                : "border-slate-800 bg-slate-900/70"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <button
                type="button"
                onClick={() => onSelectNode?.(node)}
                className="flex-1 text-left min-w-0"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-mono text-slate-400">
                    #{index + 1}
                    {exec ? ` · Wave ${exec.wave + 1}` : ""}
                  </span>
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-slate-800 text-indigo-300 border border-slate-700">
                    {node.kind}
                  </span>
                  {exec && (
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase px-2 py-0.5 rounded border ${meta.badge}`}
                    >
                      {meta.icon}
                      {exec.status.replace("_", " ")}
                    </span>
                  )}
                </div>
                <h4 className="text-sm font-bold text-white mt-1.5 break-words">{node.label}</h4>
                <p className="text-xs text-slate-400 mt-0.5 break-words">
                  {(node.config?.description as string) || `Node ID: ${node.id}`}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setExpanded((p) => ({ ...p, [node.id]: !p[node.id] }))}
                aria-label="Toggle step details"
                className="p-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 shrink-0"
              >
                {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            </div>

            {exec && (
              <div className="flex flex-wrap gap-3 text-[11px] text-slate-400 font-mono mt-2.5">
                <span>Attempts: {exec.attempts}</span>
                <span>Duration: {exec.durationMs}ms</span>
                {exec.tokensUsed > 0 && <span>Tokens: {exec.tokensUsed}</span>}
              </div>
            )}

            {exec?.status === "WAITING_APPROVAL" && onApprove && (
              <div className="mt-3 p-3 rounded-xl border border-amber-500/30 bg-amber-950/20 space-y-2.5">
                <p className="text-xs text-amber-200 font-medium">
                  {(node.config?.approvalPrompt as string) ||
                    "Human approval required before continuing downstream branches."}
                </p>
                <input
                  type="text"
                  value={approvalNote}
                  onChange={(e) => setApprovalNote(e.target.value)}
                  placeholder="Optional review note..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white placeholder-slate-500"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyApproval}
                    onClick={() => onApprove("approve", approvalNote)}
                    className="flex-1 min-w-[120px] py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white"
                  >
                    Approve &amp; Resume
                  </button>
                  <button
                    type="button"
                    disabled={busyApproval}
                    onClick={() => onApprove("reject", approvalNote)}
                    className="flex-1 min-w-[120px] py-2 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-semibold text-white"
                  >
                    Reject
                  </button>
                </div>
              </div>
            )}

            {isExpanded && (
              <div className="mt-3 pt-3 border-t border-slate-800 space-y-2.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="text-slate-400 font-semibold mb-1">Dependencies</div>
                    <div className="text-slate-200 font-mono break-all">
                      {inc.length > 0 ? inc.map((e) => `${e.source}${e.condition ? ` (${e.condition})` : ""}`).join(", ") : "Entry node"}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="text-slate-400 font-semibold mb-1">Outgoing Routes</div>
                    <div className="text-slate-200 font-mono break-all">
                      {out.length > 0 ? out.map((e) => `${e.target}${e.condition ? ` [${e.condition}]` : ""}`).join(", ") : "Terminal node"}
                    </div>
                  </div>
                </div>

                {exec?.error && (
                  <div className="p-2.5 rounded-lg bg-rose-950/40 border border-rose-500/30 text-rose-200 break-words">
                    {exec.error}
                  </div>
                )}

                {exec?.output !== undefined && exec.output !== null && (
                  <div>
                    <div className="text-[11px] font-semibold text-slate-400 mb-1">Node Output</div>
                    <pre className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-emerald-300 overflow-x-auto max-h-48">
                      {JSON.stringify(exec.output, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

