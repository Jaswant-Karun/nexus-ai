"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { ADMIN_SUBNAV } from "@/lib/admin-ui";
import {
  Activity,
  Bot,
  Building2,
  Cpu,
  FileCode2,
  GitFork,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Terminal,
  Users,
} from "lucide-react";

interface AdminSummaryData {
  totalUsers: number;
  activeUsers: number;
  totalOrgs: number;
  totalProjects: number;
  totalAgents: number;
  agentExecutions: number;
  totalWorkflows: number;
  workflowExecutions: number;
  workflowSuccessRatePct: number | null;
  totalFiles: number;
  totalAiJobs: number;
  totalDocs: number;
  aiRequests: number;
  estimatedCostUsd: number;
  errorRatePct: number | null;
  avgLatencyMs: number | null;
}

interface SystemHealthService {
  id: string;
  name: string;
  status: "healthy" | "degraded" | "unavailable";
  latencyMs: number | null;
  detail: string;
}

export default function AdminHubPage() {
  const [summary, setSummary] = useState<AdminSummaryData | null>(null);
  const [services, setServices] = useState<SystemHealthService[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [sumRes, sysRes] = await Promise.all([
        fetch("/api/admin/summary?range=30d", { cache: "no-store" }),
        fetch("/api/admin/system", { cache: "no-store" }),
      ]);
      const sumJson = (await sumRes.json()) as {
        success?: boolean;
        data?: AdminSummaryData;
        error?: string;
      };
      if (!sumRes.ok || !sumJson.success || !sumJson.data) {
        throw new Error(sumJson.error ?? `HTTP ${sumRes.status}`);
      }
      setSummary(sumJson.data);

      const sysJson = (await sysRes.json().catch(() => null)) as {
        success?: boolean;
        data?: { services?: SystemHealthService[] };
      } | null;
      if (sysRes.ok && sysJson?.success && Array.isArray(sysJson.data?.services)) {
        setServices(sysJson.data.services);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin overview");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const healthyCount = services.filter((s) => s.status === "healthy").length;

  return (
    <ModuleLayout
      title="Platform Administration Console"
      subtitle="Canonical control plane for users, RBAC, organizations, models, prompts, security, features & health"
      subnav={ADMIN_SUBNAV}
      actions={
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      }
    >
      <div className="space-y-6">
        {error && (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200 flex items-center justify-between gap-3">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void load()}
              className="rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white"
            >
              Retry
            </button>
          </div>
        )}

        {/* Cluster Status Banner */}
        <div className="p-4 sm:p-5 rounded-2xl bg-indigo-950/20 border border-indigo-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600/30 border border-indigo-500/40 flex items-center justify-center text-indigo-400 shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">Canonical Admin Control Plane</h3>
              <p className="text-xs text-slate-400">
                All actions require ADMIN or SYSTEM role verification and record immutable security audit trails.
              </p>
            </div>
          </div>
          <span
            className={`self-start sm:self-auto text-xs font-mono font-bold px-3 py-1 rounded-full border ${
              loading
                ? "bg-amber-500/10 text-amber-300 border-amber-500/20"
                : healthyCount === services.length && services.length > 0
                  ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/20"
                  : "bg-amber-500/10 text-amber-300 border-amber-500/20"
            }`}
          >
            {loading ? "Probing…" : `${healthyCount}/${services.length} Services Healthy`}
          </span>
        </div>

        {/* Live Telemetry Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="text-xs text-slate-400">Users & Active (30d)</div>
            <div className="text-2xl font-bold text-white mt-1">
              {summary ? `${summary.activeUsers} / ${summary.totalUsers}` : "—"}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              Across {summary?.totalOrgs ?? "—"} organization(s)
            </div>
          </div>
          <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="text-xs text-slate-400">AI Requests & Cost</div>
            <div className="text-2xl font-bold text-white mt-1">
              {summary ? summary.aiRequests : "—"}
            </div>
            <div className="text-[11px] text-emerald-400 mt-1">
              Est. ${summary ? summary.estimatedCostUsd.toFixed(4) : "0.0000"}
            </div>
          </div>
          <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="text-xs text-slate-400">Workflows & Agents</div>
            <div className="text-2xl font-bold text-white mt-1">
              {summary ? `${summary.workflowExecutions} WF · ${summary.agentExecutions} AG` : "—"}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              Pass rate: {summary?.workflowSuccessRatePct === null || summary?.workflowSuccessRatePct === undefined ? "Unavailable" : `${summary.workflowSuccessRatePct}%`}
            </div>
          </div>
          <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="text-xs text-slate-400">Docs & Processing Jobs</div>
            <div className="text-2xl font-bold text-white mt-1">
              {summary ? `${summary.totalDocs} docs` : "—"}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              {summary?.totalAiJobs ?? 0} completed jobs · {summary?.totalFiles ?? 0} files
            </div>
          </div>
        </div>

        {/* All Admin Modules Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            { href: "/admin/users", icon: Users, color: "text-indigo-400", title: "Users, Roles & RBAC", desc: "Manage members, assign roles, revoke sessions, and customize role permissions." },
            { href: "/admin/organizations", icon: Building2, color: "text-cyan-400", title: "Organizations & Billing", desc: "Configure multi-tenant orgs, plan tiers (Free/Pro/Enterprise) & usage quotas." },
            { href: "/admin/agents", icon: Bot, color: "text-violet-400", title: "Agent Registry", desc: "Inspect all 13 specialized agents, toggle availability, and inspect execution stats." },
            { href: "/admin/models", icon: Cpu, color: "text-emerald-400", title: "AI Providers & Models", desc: "Inspect provider health (without exposing secrets) and configure routing fallbacks." },
            { href: "/admin/prompts", icon: FileCode2, color: "text-amber-400", title: "Prompt Management", desc: "Manage versioned system, safety, RAG & workflow guardrail directives." },
            { href: "/admin/workflows", icon: GitFork, color: "text-pink-400", title: "Workflow Monitoring", desc: "Oversee DAG executions, schedules, cancellations & failure retries." },
            { href: "/admin/logs", icon: Terminal, color: "text-slate-300", title: "Audit Logs", desc: "Search and export sanitized security & administrative audit trails." },
            { href: "/admin/security", icon: KeyRound, color: "text-rose-400", title: "Security Events & Tokens", desc: "Monitor 2FA adoption, active sessions, locked accounts & API token revocations." },
            { href: "/admin/system", icon: Activity, color: "text-emerald-400", title: "System Health & Queues", desc: "Live PostgreSQL, Qdrant, FastAPI, n8n, and Ollama probes + maintenance runners." },
            { href: "/admin/settings", icon: Sliders, color: "text-brand-400", title: "Feature Controls & Settings", desc: "Toggle platform feature flags and tune rate limits, uploads, and TTL policies." },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 hover:border-indigo-500/40 transition-all group block"
              >
                <Icon className={`w-5 h-5 ${item.color} mb-2`} />
                <h4 className="text-sm font-bold text-white group-hover:text-indigo-300 transition-colors">
                  {item.title}
                </h4>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">{item.desc}</p>
              </Link>
            );
          })}
        </div>
      </div>
    </ModuleLayout>
  );
}
