'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { authFetch } from '@/lib/auth-fetch';
import { Save, CheckCircle2, Sliders, AlertCircle } from 'lucide-react';

const settingsSubnav = [
  { label: 'All Settings', href: '/settings' },
  { label: 'General', href: '/settings/general' },
  { label: 'Theme & Display', href: '/settings/theme' },
  { label: 'Notifications', href: '/settings/notifications' },
  { label: 'Privacy & Data', href: '/settings/privacy' },
  { label: 'AI Models', href: '/settings/ai' },
  { label: 'Storage Engine', href: '/settings/storage' },
  { label: 'Integrations', href: '/settings/integrations' },
  { label: 'Security & Auth', href: '/settings/security' },
];

export default function AiSettingsPage() {
  const [defaultChatModel, setDefaultChatModel] = useState('auto');
  const [fallbackModel, setFallbackModel] = useState('gemini-2.5-flash');
  const [defaultTemperature, setDefaultTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(4096);
  const [enableStreaming, setEnableStreaming] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/settings/user');
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: {
          ai?: {
            defaultChatModel: string;
            fallbackModel: string;
            defaultTemperature: number;
            maxTokens: number;
            enableStreaming: boolean;
          };
        };
        error?: string;
      };
      if (!res.ok || !json.success || !json.data?.ai) {
        throw new Error(json.error || `Failed to load AI settings (${res.status})`);
      }
      setDefaultChatModel(json.data.ai.defaultChatModel);
      setFallbackModel(json.data.ai.fallbackModel);
      setDefaultTemperature(json.data.ai.defaultTemperature);
      setMaxTokens(json.data.ai.maxTokens);
      setEnableStreaming(json.data.ai.enableStreaming);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const res = await authFetch('/api/settings/user', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ai: {
            defaultChatModel,
            fallbackModel,
            defaultTemperature,
            maxTokens,
            enableStreaming,
          },
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to save AI settings (${res.status})`);
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save AI settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModuleLayout
      title="AI Models & Inference Routing"
      subtitle="Persistent user foundation model defaults, temperature bounds, and streaming preferences"
      subnav={settingsSubnav}
      actions={
        <button
          type="button"
          disabled={loading || saving}
          onClick={() => void handleSave()}
          className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-all shadow-md shadow-indigo-600/30 flex items-center gap-1.5"
        >
          <Save className="w-3.5 h-3.5" /> {saving ? 'Saving…' : 'Save AI Configuration'}
        </button>
      }
    >
      <div className="max-w-3xl space-y-6">
        {error && (
          <div className="p-3.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs flex items-center justify-between gap-3">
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
          <div className="p-3.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            AI model preferences persisted to PostgreSQL.
          </div>
        )}

        {loading ? (
          <div className="p-8 rounded-2xl border border-slate-800 bg-slate-900/60 text-center text-xs text-slate-400">
            Loading AI configuration…
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-5 text-xs">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Sliders className="w-4 h-4 text-indigo-400" /> Inference Defaults
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-slate-300 font-medium block">Default Chat Model</label>
                <select
                  value={defaultChatModel}
                  onChange={(e) => setDefaultChatModel(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white"
                >
                  <option value="auto">Auto Router (Recommended)</option>
                  <option value="gemini-2.5-flash">Gemini 2.5 Flash</option>
                  <option value="gemini-2.5-pro">Gemini 2.5 Pro</option>
                  <option value="gpt-4o">OpenAI GPT-4o</option>
                  <option value="claude-3-5-sonnet">Claude 3.5 Sonnet</option>
                  <option value="llama3.2">Ollama Llama 3.2</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-slate-300 font-medium block">Fallback Model</label>
                <select
                  value={fallbackModel}
                  onChange={(e) => setFallbackModel(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white"
                >
                  <option value="gemini-2.5-flash">Gemini 2.5 Flash</option>
                  <option value="claude-3-5-sonnet">Claude 3.5 Sonnet</option>
                  <option value="gpt-4o">OpenAI GPT-4o</option>
                  <option value="llama3.2">Ollama Llama 3.2</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-slate-300 font-medium block">
                  Default Temperature ({defaultTemperature.toFixed(2)})
                </label>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={defaultTemperature}
                  onChange={(e) => setDefaultTemperature(parseFloat(e.target.value))}
                  className="w-full accent-indigo-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-slate-300 font-medium block">Max Output Tokens</label>
                <input
                  type="number"
                  min={64}
                  max={32768}
                  value={maxTokens}
                  onChange={(e) => setMaxTokens(parseInt(e.target.value, 10) || 4096)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white"
                />
              </div>
            </div>

            <label className="flex items-center justify-between pt-3 border-t border-slate-800 cursor-pointer">
              <div>
                <span className="font-semibold text-white block">Enable Token Streaming (SSE)</span>
                <span className="text-slate-400">Stream incremental tokens in chat and playgrounds.</span>
              </div>
              <input
                type="checkbox"
                checked={enableStreaming}
                onChange={(e) => setEnableStreaming(e.target.checked)}
              />
            </label>
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
