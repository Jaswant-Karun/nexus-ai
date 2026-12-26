'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { authFetch } from '@/lib/auth-fetch';
import { Save, Building, AlertCircle, CheckCircle2 } from 'lucide-react';

const orgSubnav = [
  { label: 'Organization Overview', href: '/organization' },
  { label: 'Teams', href: '/organization/teams' },
  { label: 'Members', href: '/organization/members' },
  { label: 'Departments', href: '/organization/departments' },
  { label: 'Organization Settings', href: '/organization/settings' },
];

export default function OrganizationSettingsPage() {
  const [orgName, setOrgName] = useState('');
  const [enforce2fa, setEnforce2fa] = useState(false);
  const [enforceSso, setEnforceSso] = useState(false);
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
          canEdit: boolean;
          preferences: { security: { enforce2fa: boolean; enforceSso: boolean } };
        };
        error?: string;
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || `Failed to load organization settings (${res.status})`);
      }
      setOrgName(json.data.name);
      setCanEdit(json.data.canEdit);
      setEnforce2fa(json.data.preferences.security.enforce2fa);
      setEnforceSso(json.data.preferences.security.enforceSso);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load organization settings');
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
          name: orgName.trim(),
          security: { enforce2fa, enforceSso },
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to save organization settings (${res.status})`);
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
      await loadSettings();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save organization settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModuleLayout
      title="Organization Security & Tenant Policies"
      subtitle="Admin-governed organization profile and security mandates persisted in PostgreSQL"
      subnav={orgSubnav}
      actions={
        <button
          type="button"
          disabled={loading || saving || !canEdit}
          onClick={() => void handleSave()}
          className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-all shadow-md shadow-indigo-600/30 flex items-center gap-1.5"
        >
          <Save className="w-3.5 h-3.5" /> {saving ? 'Saving…' : canEdit ? 'Save Org Policies' : 'Admin Only'}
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
          Organization settings persisted to PostgreSQL.
        </div>
      )}

      {loading ? (
        <div className="max-w-3xl p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-xs text-slate-400">
          Loading organization settings…
        </div>
      ) : (
        <form onSubmit={handleSave} className="max-w-3xl space-y-6">
          <div className="p-6 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Building className="w-4 h-4 text-indigo-400" /> Organization Profile
            </h3>

            <div>
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-2">
                Legal Organization Name
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white disabled:opacity-60"
              />
            </div>

            <div className="space-y-3 pt-2">
              <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-white">Mandatory Two-Factor Authentication (2FA)</div>
                  <div className="text-[11px] text-slate-400">Require all members to verify via OTP/2FA.</div>
                </div>
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={enforce2fa}
                  onChange={(e) => setEnforce2fa(e.target.checked)}
                  className="w-4 h-4 accent-indigo-600 rounded"
                />
              </label>

              <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-white">SSO Enforcement</div>
                  <div className="text-[11px] text-slate-400">Require corporate SSO for organization logins.</div>
                </div>
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={enforceSso}
                  onChange={(e) => setEnforceSso(e.target.checked)}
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
