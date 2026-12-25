"use client";

import { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { ADMIN_SUBNAV } from "@/lib/admin-ui";
import { Building2, CreditCard, Plus, RefreshCw } from "lucide-react";

interface OrgItem {
  id: string;
  name: string;
  slug: string;
  plan: string;
  createdAt: string;
  counts: {
    users: number;
    projects: number;
    agents: number;
    workflows: number;
    storageFiles: number;
  };
}

interface BillingPlanSpec {
  id: "FREE" | "PRO" | "ENTERPRISE";
  name: string;
  monthlyPriceUsd: number;
  maxSeats: number;
  maxStorageGb: number;
  monthlyTokenQuota: number;
  monthlyWorkflowQuota: number;
  features: string[];
}

interface BillingUsagePayload {
  organization: { id: string; name: string; slug: string; plan: string } | null;
  activePlan: BillingPlanSpec;
  plans: BillingPlanSpec[];
  usage: {
    seatsUsed: number;
    seatsLimit: number;
    storageGbUsed: number;
    storageGbLimit: number;
    tokensUsedMonth: number;
    monthlyTokenQuota: number;
    workflowRunsMonth: number;
    monthlyWorkflowQuota: number;
    estimatedAiSpendMonthUsd: number;
  };
}

export default function AdminOrganizationsPage() {
  const [orgs, setOrgs] = useState<OrgItem[]>([]);
  const [billing, setBilling] = useState<BillingUsagePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [newOrgName, setNewOrgName] = useState("");
  const [newOrgPlan, setNewOrgPlan] = useState("FREE");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [orgRes, billRes] = await Promise.all([
        fetch("/api/admin/organizations", { cache: "no-store" }),
        fetch("/api/admin/billing", { cache: "no-store" }),
      ]);
      const orgJson = (await orgRes.json()) as {
        success?: boolean;
        data?: OrgItem[];
        error?: string;
      };
      const billJson = (await billRes.json()) as {
        success?: boolean;
        data?: BillingUsagePayload;
        error?: string;
      };
      if (!orgRes.ok || !orgJson.success) {
        throw new Error(orgJson.error ?? `HTTP ${orgRes.status}`);
      }
      setOrgs(orgJson.data ?? []);
      if (billRes.ok && billJson.success && billJson.data) {
        setBilling(billJson.data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load organizations & billing");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const changePlan = async (organizationId: string, plan: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/billing", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId, plan }),
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }
      setNotice(`Subscription plan updated to ${plan}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update plan");
    } finally {
      setBusy(false);
    }
  };

  const createOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/organizations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newOrgName.trim(), plan: newOrgPlan }),
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }
      setNewOrgName("");
      setNotice("Organization created and audited.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create organization");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModuleLayout
      title="Organizations, Subscriptions & Billing Quotas"
      subtitle="Manage multi-tenant organizations, plan tiers, monthly token/workflow quotas & storage limits"
      subnav={ADMIN_SUBNAV}
      actions={
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      }
    >
      <div className="space-y-6">
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-200">
            {notice}
          </div>
        )}

        {/* Current Subscription & Quota Utilization */}
        {billing && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-emerald-400" />
                <h2 className="text-sm font-bold text-white">
                  Current Plan: {billing.activePlan.name} (${billing.activePlan.monthlyPriceUsd}/mo)
                </h2>
              </div>
              <span className="text-xs font-mono text-emerald-400">
                Est. AI spend this month: ${billing.usage.estimatedAiSpendMonthUsd.toFixed(4)}
              </span>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="rounded-xl bg-slate-950/70 p-3 border border-slate-800">
                <p className="text-slate-400">Team Seats</p>
                <p className="mt-1 text-lg font-bold text-white font-mono">
                  {billing.usage.seatsUsed} / {billing.usage.seatsLimit}
                </p>
              </div>
              <div className="rounded-xl bg-slate-950/70 p-3 border border-slate-800">
                <p className="text-slate-400">Storage Used</p>
                <p className="mt-1 text-lg font-bold text-white font-mono">
                  {billing.usage.storageGbUsed} / {billing.usage.storageGbLimit} GB
                </p>
              </div>
              <div className="rounded-xl bg-slate-950/70 p-3 border border-slate-800">
                <p className="text-slate-400">Monthly Tokens</p>
                <p className="mt-1 text-lg font-bold text-white font-mono">
                  {billing.usage.tokensUsedMonth.toLocaleString()} / {billing.usage.monthlyTokenQuota.toLocaleString()}
                </p>
              </div>
              <div className="rounded-xl bg-slate-950/70 p-3 border border-slate-800">
                <p className="text-slate-400">Monthly Workflow Runs</p>
                <p className="mt-1 text-lg font-bold text-white font-mono">
                  {billing.usage.workflowRunsMonth} / {billing.usage.monthlyWorkflowQuota}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {billing.plans.map((p) => {
                const isActive = p.id === billing.activePlan.id;
                return (
                  <div
                    key={p.id}
                    className={`rounded-xl border p-4 space-y-2 ${
                      isActive
                        ? "border-indigo-500/60 bg-indigo-950/20"
                        : "border-slate-800 bg-slate-950/40"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-white">{p.name}</span>
                      <span className="text-xs font-mono text-emerald-400">${p.monthlyPriceUsd}/mo</span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {p.maxSeats} seats · {p.maxStorageGb} GB · {(p.monthlyTokenQuota / 1_000_000).toFixed(1)}M tokens
                    </p>
                    <ul className="text-[11px] text-slate-300 space-y-0.5">
                      {p.features.map((f) => (
                        <li key={f}>• {f}</li>
                      ))}
                    </ul>
                    {billing.organization && (
                      <button
                        type="button"
                        disabled={isActive || busy}
                        onClick={() => void changePlan(billing.organization!.id, p.id)}
                        className={`w-full mt-2 py-1.5 rounded-lg text-xs font-semibold ${
                          isActive
                            ? "bg-indigo-600/30 text-indigo-300 cursor-default"
                            : "bg-slate-800 hover:bg-indigo-600 text-white"
                        }`}
                      >
                        {isActive ? "Active Plan" : `Switch to ${p.id}`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Create Organization Form */}
        <form
          onSubmit={createOrg}
          className="flex flex-col sm:flex-row gap-2.5 p-4 rounded-2xl bg-slate-900/50 border border-slate-800"
        >
          <input
            type="text"
            required
            placeholder="New organization name…"
            value={newOrgName}
            onChange={(e) => setNewOrgName(e.target.value)}
            className="flex-1 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500"
          />
          <select
            value={newOrgPlan}
            onChange={(e) => setNewOrgPlan(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white"
          >
            <option value="FREE">FREE</option>
            <option value="PRO">PRO</option>
            <option value="ENTERPRISE">ENTERPRISE</option>
          </select>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> Create Organization
          </button>
        </form>

        {/* Organizations List */}
        <div className="space-y-3">
          {orgs.map((org) => (
            <div
              key={org.id}
              className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <Building2 className="w-4 h-4 text-indigo-400" />
                  <h4 className="text-sm font-bold text-white">{org.name}</h4>
                  <span className="font-mono text-[11px] text-indigo-300 bg-indigo-500/10 px-2 py-0.5 rounded border border-indigo-500/20">
                    {org.plan}
                  </span>
                </div>
                <p className="text-xs text-slate-400 font-mono">
                  /{org.slug} · {org.counts.users} users · {org.counts.projects} projects · {org.counts.agents} agents · {org.counts.workflows} workflows · {org.counts.storageFiles} files
                </p>
              </div>
              <select
                disabled={busy}
                value={org.plan}
                onChange={(e) => void changePlan(org.id, e.target.value)}
                aria-label={`Plan for ${org.name}`}
                className="self-start sm:self-center rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
              >
                <option value="FREE">FREE</option>
                <option value="PRO">PRO</option>
                <option value="ENTERPRISE">ENTERPRISE</option>
              </select>
            </div>
          ))}
        </div>
      </div>
    </ModuleLayout>
  );
}
