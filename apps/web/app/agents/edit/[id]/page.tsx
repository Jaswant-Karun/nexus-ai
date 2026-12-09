'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { agentsSubnav, type CustomDbAgent, type RegisteredAgentSpec } from '@/lib/agents-ui';
import { AlertCircle, ArrowLeft, Bot, CheckCircle2, Save, Shield, Sliders } from 'lucide-react';

export default function AgentEditPage() {
  const params = useParams();
  const id = String(params?.id || '').trim();

  const [mode, setMode] = useState<'registry' | 'custom' | null>(null);
  const [spec, setSpec] = useState<RegisteredAgentSpec | null>(null);
  const [customAgent, setCustomAgent] = useState<CustomDbAgent | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Registry policy fields
  const [enabled, setEnabled] = useState(true);
  const [defaultModel, setDefaultModel] = useState('auto');
  const [temperature, setTemperature] = useState('0.2');
  const [timeoutSeconds, setTimeoutSeconds] = useState('45');
  const [maxRetries, setMaxRetries] = useState('2');
  const [permissionsText, setPermissionsText] = useState('');

  // Custom Prisma agent fields
  const [customName, setCustomName] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [customStatus, setCustomStatus] = useState('ACTIVE');

  const loadAgent = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setLoadError(null);
    try {
      const regRes = await fetch(`/api/agents/registry/${encodeURIComponent(id)}`, { cache: 'no-store' });
      if (regRes.ok) {
        const body = await regRes.json();
        const s: RegisteredAgentSpec | null = body?.agent ?? body?.data?.agent ?? null;
        if (s) {
          setMode('registry');
          setSpec(s);
          setEnabled(s.enabled);
          setDefaultModel(s.model_requirements.default_model || 'auto');
          setTemperature(String(s.temperature));
          setTimeoutSeconds(String(s.policy.timeout_seconds));
          setMaxRetries(String(s.policy.max_retries));
          setPermissionsText(s.permissions.join(', '));
          setLoading(false);
          return;
        }
      }

      const dbRes = await fetch(`/api/agents/${encodeURIComponent(id)}`, { cache: 'no-store' });
      if (dbRes.ok) {
        const dbBody = await dbRes.json();
        const c: CustomDbAgent | undefined = dbBody?.data;
        if (c) {
          setMode('custom');
          setCustomAgent(c);
          setCustomName(c.name);
          setCustomDesc(c.description);
          setCustomStatus(c.status);
          const cfg = (c.config || {}) as Record<string, unknown>;
          setDefaultModel(String(cfg.model || 'auto'));
          setTemperature(String(cfg.temperature ?? 0.3));
          setLoading(false);
          return;
        }
      }

      setLoadError(`Agent '${id}' not found.`);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Failed to load agent configuration');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadAgent();
  }, [loadAgent]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      if (mode === 'registry' && spec) {
        const permissions = permissionsText
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean);
        const res = await fetch(`/api/agents/registry/${encodeURIComponent(spec.type)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            enabled,
            default_model: defaultModel.trim() || 'auto',
            temperature: Math.min(2, Math.max(0, Number(temperature) || 0.2)),
            timeout_seconds: Math.min(300, Math.max(1, Number(timeoutSeconds) || 45)),
            max_retries: Math.min(5, Math.max(0, Math.round(Number(maxRetries) || 0))),
            permissions,
          }),
        });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) {
          setSaveError(payload?.detail || payload?.error || `Save failed (HTTP ${res.status})`);
        } else {
          setSaved(true);
          setTimeout(() => setSaved(false), 3000);
        }
      } else if (mode === 'custom' && customAgent) {
        const res = await fetch(`/api/agents/${encodeURIComponent(customAgent.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: customName.trim(),
            description: customDesc.trim(),
            status: customStatus,
            config: {
              ...(customAgent.config || {}),
              model: defaultModel,
              temperature: Number(temperature) || 0.3,
            },
          }),
        });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) {
          setSaveError(payload?.error || `Save failed (HTTP ${res.status})`);
        } else {
          setSaved(true);
          setTimeout(() => setSaved(false), 3000);
        }
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Network error saving configuration');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModuleLayout
      title={`Configure: ${spec?.name || customAgent?.name || id}`}
      subtitle="Persist model routing, timeout/retry policy, permissions, and runtime status"
      subnav={agentsSubnav}
      actions={
        <Link
          href={`/agents/${encodeURIComponent(id)}`}
          className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Agent
        </Link>
      }
    >
      {loading ? (
        <div className="h-64 rounded-2xl bg-slate-900/50 border border-slate-800 animate-pulse" />
      ) : loadError ? (
        <div className="p-6 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-sm text-rose-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400" />
          {loadError}
        </div>
      ) : (
        <form onSubmit={handleSave} className="max-w-3xl space-y-6">
          {mode === 'registry' && spec ? (
            <>
              <div className="p-5 sm:p-6 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-indigo-400" /> Specialist Runtime Policy ({spec.icon} {spec.type})
                  </h3>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => setEnabled(e.target.checked)}
                      className="rounded accent-indigo-600"
                    />
                    Agent Enabled
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">Default Model</label>
                    <select
                      value={defaultModel}
                      onChange={(e) => setDefaultModel(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs sm:text-sm text-white focus:border-indigo-500 outline-none"
                    >
                      <option value="auto">auto (Smart Provider Routing)</option>
                      <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                      <option value="claude-3-5-sonnet">claude-3-5-sonnet</option>
                      <option value="gpt-4o">gpt-4o</option>
                      <option value="gpt-4o-mini">gpt-4o-mini</option>
                      <option value="deepseek-chat">deepseek-chat</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">Temperature (0.0 – 2.0)</label>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="2"
                      value={temperature}
                      onChange={(e) => setTemperature(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs sm:text-sm text-white focus:border-indigo-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">Timeout (seconds, 1–300)</label>
                    <input
                      type="number"
                      min="1"
                      max="300"
                      value={timeoutSeconds}
                      onChange={(e) => setTimeoutSeconds(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs sm:text-sm text-white focus:border-indigo-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">Max Retries (0–5)</label>
                    <input
                      type="number"
                      min="0"
                      max="5"
                      value={maxRetries}
                      onChange={(e) => setMaxRetries(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs sm:text-sm text-white focus:border-indigo-500 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs text-slate-400 flex items-center gap-1.5 mb-1">
                    <Shield className="w-3.5 h-3.5 text-emerald-400" /> Permissions (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={permissionsText}
                    onChange={(e) => setPermissionsText(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono text-white focus:border-indigo-500 outline-none"
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="p-5 sm:p-6 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Bot className="w-4 h-4 text-indigo-400" /> Custom Agent Details
              </h3>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Name</label>
                <input
                  required
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Description</label>
                <textarea
                  required
                  rows={3}
                  value={customDesc}
                  onChange={(e) => setCustomDesc(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-sm text-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Status</label>
                  <select
                    value={customStatus}
                    onChange={(e) => setCustomStatus(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-sm text-white"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="INACTIVE">INACTIVE</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Model</label>
                  <input
                    value={defaultModel}
                    onChange={(e) => setDefaultModel(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-sm text-white"
                  />
                </div>
              </div>
            </div>
          )}

          {saveError && (
            <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-xs text-rose-200">
              {saveError}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2"
            >
              {saved ? (
                <>
                  <CheckCircle2 className="w-4 h-4" /> Saved
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Configuration'}
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </ModuleLayout>
  );
}
