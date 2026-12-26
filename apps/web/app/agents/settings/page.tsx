'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { authFetch } from '@/lib/auth-fetch';
import { Save, ShieldCheck, Cpu, CheckCircle2, AlertCircle } from 'lucide-react';

const agentsSubnav = [
  { label: 'Agent Fleet', href: '/agents' },
  { label: 'Create Agent', href: '/agents/create' },
  { label: 'Marketplace', href: '/agents/marketplace' },
  { label: 'Agent Memory', href: '/agents/memory' },
  { label: 'Performance', href: '/agents/performance' },
  { label: 'Audit Logs', href: '/agents/logs' },
  { label: 'Fleet Settings', href: '/agents/settings' },
];

export default function AgentSettingsPage() {
  const [maxConcurrency, setMaxConcurrency] = useState(4);
  const [consensusThreshold, setConsensusThreshold] = useState(0.85);
  const [autoFallback, setAutoFallback] = useState(true);
  const [sandboxIsolation, setSandboxIsolation] = useState(true);
  const [canEdit, setCanEdit] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/settings/organization');
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: {
          canEdit: boolean;
          preferences: {
            agents: {
              maxConcurrency: number;
              consensusThreshold: number;
              autoFallback: boolean;
              sandboxIsolation: boolean;
            };
          };
        };
        error?: string;
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || `Failed to load fleet settings (${res.status})`);
      }
      setCanEdit(json.data.canEdit);
      setMaxConcurrency(json.data.preferences.agents.maxConcurrency);
      setConsensusThreshold(json.data.preferences.agents.consensusThreshold);
      setAutoFallback(json.data.preferences.agents.autoFallback);
      setSandboxIsolation(json.data.preferences.agents.sandboxIsolation);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load fleet settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (saving || !canEdit) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const res = await authFetch('/api/settings/organization', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agents: { maxConcurrency, consensusThreshold, autoFallback, sandboxIsolation },
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to save fleet settings (${res.status})`);
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save fleet settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModuleLayout
      title="Fleet Governance & Cluster Settings"
      subtitle="Admin-governed agent execution concurrency limits, consensus thresholds, and fallback policies"
      subnav={agentsSubnav}
      actions={
        <button
          type="button"
          disabled={loading || saving || !canEdit}
          onClick={() => void handleSave()}
          className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-all shadow-md shadow-indigo-600/30 flex items-center gap-1.5"
        >
          <Save className="w-3.5 h-3.5" /> {saving ? 'Saving…' : canEdit ? 'Save Fleet Policies' : 'Admin Only'}
        </button>
      }
    >
      {error && (
        <div className="mb-4 p-3.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => void loadSettings()}
            className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {saved && (
        <div className="mb-4 p-3.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          Agent fleet policies persisted to PostgreSQL.
        </div>
      )}

      {loading ? (
        <div className="max-w-3xl p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-xs text-slate-400">
          Loading agent fleet policies…
        </div>
      ) : (
        <form onSubmit={handleSave} className="max-w-3xl space-y-6">
          <div className="p-6 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Cpu className="w-4 h-4 text-indigo-400" /> Concurrency & Queue Policy
            </h3>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-slate-300 font-medium">Max Concurrent Autonomous Agents</span>
                <span className="text-indigo-400 font-mono font-bold">{maxConcurrency} workers</span>
              </div>
              <input
                type="range"
                min={1}
                max={64}
                step={1}
                disabled={!canEdit}
                value={maxConcurrency}
                onChange={(e) => setMaxConcurrency(parseInt(e.target.value, 10))}
                className="w-full accent-indigo-500 disabled:opacity-60"
              />
            </div>
          </div>

          <div className="p-6 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" /> Multi-Agent Consensus & Isolation
            </h3>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-slate-300 font-medium">Minimum Agreement Threshold</span>
                <span className="text-emerald-400 font-mono font-bold">{Math.round(consensusThreshold * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={1}
                step={0.05}
                disabled={!canEdit}
                value={consensusThreshold}
                onChange={(e) => setConsensusThreshold(parseFloat(e.target.value))}
                className="w-full accent-emerald-500 disabled:opacity-60"
              />
            </div>

            <label className="flex items-center justify-between pt-2 border-t border-slate-800 text-xs cursor-pointer">
              <span className="text-slate-200 font-medium">Automatic Multi-Provider Fallback</span>
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={autoFallback}
                onChange={(e) => setAutoFallback(e.target.checked)}
              />
            </label>

            <label className="flex items-center justify-between pt-2 border-t border-slate-800 text-xs cursor-pointer">
              <span className="text-slate-200 font-medium">Strict Tenant Sandbox Isolation</span>
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={sandboxIsolation}
                onChange={(e) => setSandboxIsolation(e.target.checked)}
              />
            </label>
          </div>
        </form>
      )}
    </ModuleLayout>
  );
}
