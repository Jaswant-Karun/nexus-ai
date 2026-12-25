"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { Download } from "lucide-react";
import {
  ActivityTrendChart,
  DateRangeToolbar,
  PricingAssumptionsCard,
  ProviderMixPanel,
} from "@/components/analytics/AnalyticsCharts";
import {
  formatCompact,
  formatLatency,
  formatPct,
  formatUsd,
  type PlatformAnalyticsPayload,
} from "@/components/analytics/analytics-types";

const adminSubnav = [
  { label: "Admin Overview", href: "/admin" },
  { label: "Users", href: "/admin/users" },
  { label: "Organizations", href: "/admin/organizations" },
  { label: "Fleet Agents", href: "/admin/agents" },
  { label: "Model Providers", href: "/admin/models" },
  { label: "Workflows", href: "/admin/workflows" },
  { label: "Storage & DB", href: "/admin/storage" },
  { label: "Cluster Logs", href: "/admin/logs" },
  { label: "Security & SSO", href: "/admin/security" },
  { label: "System Health", href: "/admin/system" },
  { label: "Backups", href: "/admin/backups" },
  { label: "Admin Settings", href: "/admin/settings" },
];

export default function AdminAnalyticsPage() {
  const [data, setData] = useState<PlatformAnalyticsPayload | null>(null);
  const [range, setRange] = useState("30d");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (nextRange = range) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(
        `/api/analytics?scope=cluster&range=${encodeURIComponent(nextRange)}`,
        { cache: "no-store" },
      );
      const json = (await res.json()) as {
        success: boolean;
        data?: PlatformAnalyticsPayload;
        error?: string;
      };
      if (json.success && json.data) setData(json.data);
      else setError(json.error ?? "Failed to load cluster analytics");
    } catch {
      setError("Network error");
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    void load(range);
  }, [load, range]);

  return (
    <ModuleLayout
      title="Cluster-Wide Resource & Financial Analytics"
      subtitle="Live multi-tenant billing attribution, AI token consumption, workflow outcomes, and agent telemetry"
      subnav={adminSubnav}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <DateRangeToolbar
            range={range}
            from=""
            to=""
            loading={loading}
            onRangeChange={(p) => setRange(p)}
            onRefresh={() => void load(range)}
          />
          <Link
            href="/analytics/export"
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-all flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export
          </Link>
        </div>
      }
    >
      <div className="space-y-6">
        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
            {error}
          </div>
        )}
        {loading && !data ? (
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-24 rounded-2xl border border-slate-800 bg-slate-900/50 animate-pulse" />
            ))}
          </div>
        ) : (
          data && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400 mb-1">Estimated Cluster Spend</div>
                  <div className="text-2xl font-bold text-emerald-400 font-mono">
                    {formatUsd(data.ai.estimatedCostUsd.current)}
                  </div>
                  <div className="text-xs text-slate-400 mt-1">
                    {formatCompact(data.ai.totalTokens.current)} tokens billed across catalog rates
                  </div>
                </div>
                <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400 mb-1">Cluster Inferences</div>
                  <div className="text-2xl font-bold text-white font-mono">
                    {formatCompact(data.ai.requests.current)}
                  </div>
                  <div className="text-xs text-indigo-400 mt-1">
                    Mean latency: {formatLatency(data.ai.avgLatencyMs.value)} · Err: {formatPct(data.ai.errorRatePct.value)}
                  </div>
                </div>
                <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400 mb-1">Users & Projects</div>
                  <div className="text-2xl font-bold text-white font-mono">
                    {data.users.activeUsers.current} / {data.users.totalUsers.current}
                  </div>
                  <div className="text-xs text-emerald-400 mt-1">
                    {data.projects.totalProjects.current} projects · {data.conversations.totalConversations.current} convs
                  </div>
                </div>
                <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400 mb-1">Workflows & Agents</div>
                  <div className="text-2xl font-bold text-white font-mono">
                    {data.workflows.executions.current} WF · {data.agents.executions.current} AG
                  </div>
                  <div className="text-xs text-slate-400 mt-1">
                    WF pass: {formatPct(data.workflows.successRatePct.value)} · {data.documentJobs.totalJobs.current} doc jobs
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2">
                  <ActivityTrendChart series={data.timeSeries} title="Cluster Inference & Workflow Volume" />
                </div>
                <ProviderMixPanel providers={data.ai.byProvider} />
              </div>

              <PricingAssumptionsCard
                methodology={data.pricingAssumptions.methodology}
                models={data.pricingAssumptions.models}
              />
            </>
          )
        )}
      </div>
    </ModuleLayout>
  );
}
