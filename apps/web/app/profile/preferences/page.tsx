'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { authFetch } from '@/lib/auth-fetch';
import { Sliders, Save, Moon, Monitor, Globe, AlertCircle, CheckCircle2 } from 'lucide-react';

const profileSubnav = [
  { label: 'Profile Overview', href: '/profile' },
  { label: 'Account Details', href: '/profile/account' },
  { label: 'Security & 2FA', href: '/profile/security' },
  { label: 'Preferences', href: '/profile/preferences' },
  { label: 'Billing & Plan', href: '/profile/billing' },
  { label: 'Personal API Keys', href: '/profile/api-keys' },
];

export default function ProfilePreferencesPage() {
  const [theme, setTheme] = useState<'dark' | 'slate' | 'system' | 'light'>('dark');
  const [streamAudio, setStreamAudio] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPrefs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/settings/user');
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: { ui?: { theme: 'dark' | 'slate' | 'system' | 'light'; streamAudio: boolean } };
        error?: string;
      };
      if (!res.ok || !json.success || !json.data?.ui) {
        throw new Error(json.error || `Failed to load preferences (${res.status})`);
      }
      setTheme(json.data.ui.theme);
      setStreamAudio(json.data.ui.streamAudio);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load preferences');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPrefs();
  }, [loadPrefs]);

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const res = await authFetch('/api/settings/user', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ui: { theme, streamAudio } }),
      });
      const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to save preferences (${res.status})`);
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save preferences');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModuleLayout
      title="User Interface & Audio Preferences"
      subtitle="Customize your persisted platform theme and notification audio preferences"
      subnav={profileSubnav}
      actions={
        <button
          type="button"
          disabled={loading || saving}
          onClick={() => void handleSave()}
          className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-all shadow-md shadow-indigo-600/30 flex items-center gap-1.5"
        >
          <Save className="w-3.5 h-3.5" /> {saving ? 'Saving…' : 'Save Preferences'}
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
            onClick={() => void loadPrefs()}
            className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {saved && (
        <div className="mb-4 p-3.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          Preferences persisted to PostgreSQL.
        </div>
      )}

      {loading ? (
        <div className="max-w-3xl p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-xs text-slate-400">
          Loading preferences…
        </div>
      ) : (
        <form onSubmit={handleSave} className="max-w-3xl space-y-6">
          <div className="p-6 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Sliders className="w-4 h-4 text-indigo-400" /> Appearance & Theme
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { id: 'dark' as const, label: 'Dark Mode (OLED)', icon: Moon },
                { id: 'slate' as const, label: 'Slate Gray', icon: Monitor },
                { id: 'system' as const, label: 'System Default', icon: Globe },
              ].map((opt) => {
                const Icon = opt.icon;
                return (
                  <button
                    type="button"
                    key={opt.id}
                    onClick={() => setTheme(opt.id)}
                    className={`p-4 rounded-xl border text-center transition-all ${
                      theme === opt.id
                        ? 'bg-indigo-600/10 border-indigo-500/50 text-indigo-300'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-5 h-5 mx-auto mb-2 text-indigo-400" />
                    <div className="text-xs font-semibold">{opt.label}</div>
                  </button>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-800 space-y-3">
              <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-white">Audio Chime on Agent Consensus</div>
                  <div className="text-[11px] text-slate-400">
                    Play subtle auditory alert when Critic Agent completes verification.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={streamAudio}
                  onChange={(e) => setStreamAudio(e.target.checked)}
                  className="w-4 h-4 accent-indigo-600 rounded"
                />
              </label>
            </div>
          </div>
        </form>
      )}
    </ModuleLayout>
  );
}
