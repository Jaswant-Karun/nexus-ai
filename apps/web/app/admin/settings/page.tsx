"use client";

import { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { ADMIN_SUBNAV } from "@/lib/admin-ui";
import { Flag, RefreshCw, Save, Sliders } from "lucide-react";

interface FeatureFlagRow {
  id: string;
  key: string;
  name: string;
  description: string;
  category: string;
  enabled: boolean;
  rolloutPct: number;
}

interface ClusterSettingsState {
  maintenanceMode: boolean;
  globalRateLimitPerMin: number;
  maxUploadSizeMb: number;
  sessionTtlMinutes: number;
  auditRetentionDays: number;
  requireEmailVerification: boolean;
  enforce2faForAdmins: boolean;
}

export default function AdminSettingsPage() {
  const [flags, setFlags] = useState<FeatureFlagRow[]>([]);
  const [settings, setSettings] = useState<ClusterSettingsState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [flagsRes, setRes] = await Promise.all([
        fetch("/api/admin/features", { cache: "no-store" }),
        fetch("/api/admin/settings", { cache: "no-store" }),
      ]);
      const flagsJson = (await flagsRes.json()) as {
        success?: boolean;
        data?: FeatureFlagRow[];
        error?: string;
      };
      const setJson = (await setRes.json()) as {
        success?: boolean;
        data?: ClusterSettingsState;
        error?: string;
      };
      if (!flagsRes.ok || !flagsJson.success) throw new Error(flagsJson.error ?? `HTTP ${flagsRes.status}`);
      if (!setRes.ok || !setJson.success || !setJson.data) throw new Error(setJson.error ?? `HTTP ${setRes.status}`);
      setFlags(flagsJson.data ?? []);
      setSettings(setJson.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleFlag = async (flag: FeatureFlagRow) => {
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/features", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: flag.id, enabled: !flag.enabled }),
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      setNotice(`Feature "${flag.name}" ${!flag.enabled ? "enabled" : "disabled"}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to toggle feature");
    }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      setNotice("Master settings persisted to PostgreSQL and audited.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModuleLayout
      title="Feature Controls & Master Settings"
      subtitle="Persistent feature flags, operational rate limits, upload caps, and security policy defaults"
      subnav={ADMIN_SUBNAV}
      actions={
        <button
          type="button"
          onClick={() => void load()}
          className="px-3.5 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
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

        {/* Feature Controls */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Flag className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-bold text-white">Platform Feature Controls</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {flags.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-white">
                    {f.name}{" "}
                    <span className="ml-1 text-[10px] uppercase font-mono text-indigo-300">
                      ({f.category})
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">{f.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void toggleFlag(f)}
                  className={`shrink-0 px-3 py-1.5 rounded-lg font-semibold border ${
                    f.enabled
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                      : "border-slate-700 bg-slate-800 text-slate-400"
                  }`}
                >
                  {f.enabled ? "ON" : "OFF"}
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Master Settings Form */}
        {settings && (
          <form
            onSubmit={saveSettings}
            className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Sliders className="w-4 h-4 text-indigo-400" /> Operational & Security Settings
              </h2>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" /> {saving ? "Saving..." : "Save Settings"}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-400">Rate Limit (req / min)</span>
                <input
                  type="number"
                  min={100}
                  max={20000}
                  value={settings.globalRateLimitPerMin}
                  onChange={(e) =>
                    setSettings({ ...settings, globalRateLimitPerMin: parseInt(e.target.value, 10) || 1000 })
                  }
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-white font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Max Upload Size (MB)</span>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={settings.maxUploadSizeMb}
                  onChange={(e) =>
                    setSettings({ ...settings, maxUploadSizeMb: parseInt(e.target.value, 10) || 50 })
                  }
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-white font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Session TTL (minutes)</span>
                <input
                  type="number"
                  min={15}
                  max={43200}
                  value={settings.sessionTtlMinutes}
                  onChange={(e) =>
                    setSettings({ ...settings, sessionTtlMinutes: parseInt(e.target.value, 10) || 1440 })
                  }
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-white font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Audit Retention (days)</span>
                <input
                  type="number"
                  min={7}
                  max={3650}
                  value={settings.auditRetentionDays}
                  onChange={(e) =>
                    setSettings({ ...settings, auditRetentionDays: parseInt(e.target.value, 10) || 90 })
                  }
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-white font-mono"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              {[
                {
                  key: "maintenanceMode" as const,
                  label: "Cluster Maintenance Mode",
                },
                {
                  key: "requireEmailVerification" as const,
                  label: "Require Email Verification",
                },
                {
                  key: "enforce2faForAdmins" as const,
                  label: "Enforce 2FA for Admins",
                },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 cursor-pointer"
                >
                  <span className="text-slate-200 font-medium">{item.label}</span>
                  <input
                    type="checkbox"
                    checked={settings[item.key]}
                    onChange={(e) => setSettings({ ...settings, [item.key]: e.target.checked })}
                    className="w-4 h-4 accent-indigo-600"
                  />
                </label>
              ))}
            </div>
          </form>
        )}
      </div>
    </ModuleLayout>
  );
}
