"use client";

import { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { DateRangeToolbar, DeltaBadge } from "@/components/analytics/AnalyticsCharts";
import {
  ANALYTICS_SUBNAV,
  type PlatformAnalyticsPayload,
} from "@/components/analytics/analytics-types";

export default function AnalyticsUsersPage() {
  const [data, setData] = useState<PlatformAnalyticsPayload | null>(null);
  const [range, setRange] = useState("30d");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (nextRange = range) => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch(`/api/analytics?range=${encodeURIComponent(nextRange)}`, {
        cache: "no-store",
      });
      const json = (await r.json()) as {
        success: boolean;
        data?: PlatformAnalyticsPayload;
        error?: string;
      };
      if (json.success && json.data) setData(json.data);
      else setError(json.error ?? "Failed to load user analytics");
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
      title="User & Team Member Engagement Analytics"
      subtitle="Live organization user counts, active sessions in timeframe, verification rates, and role distribution"
      subnav={ANALYTICS_SUBNAV}
      actions={
        <DateRangeToolbar
          range={range}
          from=""
          to=""
          loading={loading}
          onRangeChange={(p) => setRange(p)}
          onRefresh={() => void load(range)}
        />
      }
    >
      <div className="space-y-6">
        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
            {error}
          </div>
        )}
        {loading && !data ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-24 rounded-2xl border border-slate-800 bg-slate-900/50 animate-pulse" />
            ))}
          </div>
        ) : (
          data && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400 mb-1">Total Workspace Users</div>
                  <div className="text-2xl font-bold text-white">
                    {data.users.totalUsers.current}
                  </div>
                  <div className="text-xs text-emerald-400 mt-1">
                    {data.users.verifiedUsers} email verified
                  </div>
                </div>
                <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs text-slate-400">Active Users (Window)</span>
                    <DeltaBadge
                      deltaPct={data.users.activeUsers.deltaPct}
                      previous={data.users.activeUsers.previous}
                    />
                  </div>
                  <div className="text-2xl font-bold text-white font-mono">
                    {data.users.activeUsers.current}
                  </div>
                  <div className="text-xs text-indigo-400 mt-1">
                    Sessions, logins, AI, workflow & RAG activity
                  </div>
                </div>
                <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs text-slate-400">New Users in Window</span>
                    <DeltaBadge
                      deltaPct={data.users.newUsersInRange.deltaPct}
                      previous={data.users.newUsersInRange.previous}
                    />
                  </div>
                  <div className="text-2xl font-bold text-white">
                    {data.users.newUsersInRange.current}
                  </div>
                  <div className="text-xs text-slate-400 mt-1">
                    Conversations: {data.conversations.totalConversations.current}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5">
                <h3 className="text-sm font-bold text-white mb-3">Role Distribution</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {data.users.byRole.map((r) => (
                    <div key={r.role} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                      <p className="text-[11px] uppercase text-slate-400">{r.role}</p>
                      <p className="text-xl font-bold text-white mt-1">{r.count}</p>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )
        )}
      </div>
    </ModuleLayout>
  );
}
