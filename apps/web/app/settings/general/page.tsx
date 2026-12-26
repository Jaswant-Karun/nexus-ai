'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { authFetch } from '@/lib/auth-fetch';
import { Save, CheckCircle2, Globe, Clock, Building2, AlertCircle } from 'lucide-react';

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

export default function GeneralSettingsPage() {
  const [appName, setAppName] = useState('');
  const [workspaceSlug, setWorkspaceSlug] = useState('');
  const [timezone, setTimezone] = useState('UTC');
  const [language, setLanguage] = useState('en-US');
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
          name: string;
          slug: string;
          canEdit: boolean;
          preferences: { general: { timezone: string; language: string } };
        };
        error?: string;
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || `Failed to load workspace settings (${res.status})`);
      }
      setAppName(json.data.name);
      setWorkspaceSlug(json.data.slug);
      setCanEdit(json.data.canEdit);
      setTimezone(json.data.preferences.general.timezone);
      setLanguage(json.data.preferences.general.language);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load workspace settings');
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
          name: appName.trim(),
          slug: workspaceSlug.trim(),
          general: { timezone, language },
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to save workspace settings (${res.status})`);
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
      await loadSettings();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save workspace settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModuleLayout
      title="General Platform Configuration"
      subtitle="Workspace identifiers, timezones, and language localization persisted in PostgreSQL"
      subnav={settingsSubnav}
      actions={
        <button
          type="button"
          disabled={loading || saving || !canEdit}
          onClick={() => void handleSave()}
          className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-all shadow-md shadow-indigo-600/30 flex items-center gap-1.5"
        >
          <Save className="w-3.5 h-3.5" /> {saving ? 'Saving…' : canEdit ? 'Save Changes' : 'Admin Only'}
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
            Workspace settings persisted to PostgreSQL.
          </div>
        )}

        {loading ? (
          <div className="p-8 rounded-2xl border border-slate-800 bg-slate-900/60 text-center text-xs text-slate-400">
            Loading workspace configuration…
          </div>
        ) : (
          <form onSubmit={handleSave} className="p-6 rounded-2xl border border-slate-200 bg-white/90 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 space-y-5">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-indigo-500" /> Workspace Name
              </label>
              <input
                type="text"
                value={appName}
                disabled={!canEdit}
                onChange={(e) => setAppName(e.target.value)}
                className="w-full bg-white border border-slate-300 text-xs text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-xl px-3.5 py-2.5 disabled:opacity-60"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Workspace URL Identifier</label>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-500 font-mono">https://nexus.ai/org/</span>
                <input
                  type="text"
                  value={workspaceSlug}
                  disabled={!canEdit}
                  onChange={(e) => setWorkspaceSlug(e.target.value)}
                  className="flex-1 min-w-[180px] bg-white border border-slate-300 text-xs text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white font-mono rounded-xl px-3.5 py-2.5 disabled:opacity-60"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-indigo-500" /> Timezone
                </label>
                <select
                  value={timezone}
                  disabled={!canEdit}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full bg-white border border-slate-300 text-xs text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-xl px-3.5 py-2.5 disabled:opacity-60"
                >
                  <option value="UTC">UTC (Coordinated Universal Time)</option>
                  <option value="America/New_York">America/New_York (EST)</option>
                  <option value="America/Los_Angeles">America/Los_Angeles (PST)</option>
                  <option value="Europe/London">Europe/London (GMT)</option>
                  <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-indigo-500" /> Language
                </label>
                <select
                  value={language}
                  disabled={!canEdit}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full bg-white border border-slate-300 text-xs text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-xl px-3.5 py-2.5 disabled:opacity-60"
                >
                  <option value="en-US">English (US)</option>
                  <option value="en-GB">English (UK)</option>
                </select>
              </div>
            </div>
          </form>
        )}
      </div>
    </ModuleLayout>
  );
}
