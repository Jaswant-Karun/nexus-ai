'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { authFetch } from '@/lib/auth-fetch';
import { Bell, Mail, Smartphone, Save, CheckCircle2, AlertCircle } from 'lucide-react';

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

export default function NotificationSettingsPage() {
  const [inAppEnabled, setInAppEnabled] = useState(true);
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [workflowCompleted, setWorkflowCompleted] = useState(true);
  const [workflowFailed, setWorkflowFailed] = useState(true);
  const [documentProcessed, setDocumentProcessed] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPrefs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/notifications/preferences');
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: {
          inAppEnabled?: boolean;
          emailEnabled?: boolean;
          pushEnabled?: boolean;
          workflowCompleted?: boolean;
          workflowFailed?: boolean;
          documentProcessed?: boolean;
        };
        error?: string;
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || `Failed to load notification preferences (${res.status})`);
      }
      setInAppEnabled(json.data.inAppEnabled ?? true);
      setEmailEnabled(json.data.emailEnabled ?? false);
      setPushEnabled(json.data.pushEnabled ?? false);
      setWorkflowCompleted(json.data.workflowCompleted ?? true);
      setWorkflowFailed(json.data.workflowFailed ?? true);
      setDocumentProcessed(json.data.documentProcessed ?? true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load preferences');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPrefs();
  }, [loadPrefs]);

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const res = await authFetch('/api/notifications/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inAppEnabled,
          emailEnabled,
          pushEnabled,
          workflowCompleted,
          workflowFailed,
          documentProcessed,
        }),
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
      title="Notification Preferences & Alerts"
      subtitle="Define persistent delivery channels and trigger conditions in PostgreSQL"
      subnav={settingsSubnav}
      actions={
        <button
          type="button"
          disabled={loading || saving}
          onClick={() => void handleSave()}
          className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-all shadow-md shadow-indigo-600/30 flex items-center gap-1.5"
        >
          <Save className="w-3.5 h-3.5" /> {saving ? 'Saving…' : 'Save Preferences'}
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
              onClick={() => void loadPrefs()}
              className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {saved && (
          <div className="p-3.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            Notification preferences saved to database.
          </div>
        )}

        {loading ? (
          <div className="p-8 rounded-2xl border border-slate-800 bg-slate-900/60 text-center text-xs text-slate-400">
            Loading notification preferences…
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-6">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Bell className="w-4 h-4 text-indigo-400" /> Event Trigger Channels
            </h3>

            <div className="space-y-4 text-xs divide-y divide-slate-800/60">
              <label className="flex items-center justify-between pt-3 first:pt-0 cursor-pointer">
                <div className="space-y-0.5 pr-4">
                  <span className="font-semibold text-white block">In-App Notifications</span>
                  <span className="text-slate-400">Real-time SSE notification feed in the workspace navbar.</span>
                </div>
                <input type="checkbox" checked={inAppEnabled} onChange={(e) => setInAppEnabled(e.target.checked)} />
              </label>

              <label className="flex items-center justify-between pt-3 cursor-pointer">
                <div className="space-y-0.5 pr-4">
                  <span className="font-semibold text-white flex items-center gap-2">
                    <Mail className="w-3.5 h-3.5 text-indigo-400" /> Email Alerts
                  </span>
                  <span className="text-slate-400">Deliver email notifications when SMTP/Resend is configured.</span>
                </div>
                <input type="checkbox" checked={emailEnabled} onChange={(e) => setEmailEnabled(e.target.checked)} />
              </label>

              <label className="flex items-center justify-between pt-3 cursor-pointer">
                <div className="space-y-0.5 pr-4">
                  <span className="font-semibold text-white flex items-center gap-2">
                    <Smartphone className="w-3.5 h-3.5 text-rose-400" /> Mobile Push Notifications
                  </span>
                  <span className="text-slate-400">Dispatch push alerts to registered mobile devices.</span>
                </div>
                <input type="checkbox" checked={pushEnabled} onChange={(e) => setPushEnabled(e.target.checked)} />
              </label>

              <label className="flex items-center justify-between pt-3 cursor-pointer">
                <div className="space-y-0.5 pr-4">
                  <span className="font-semibold text-white">Workflow Completions</span>
                  <span className="text-slate-400">Notify when DAG workflows complete.</span>
                </div>
                <input type="checkbox" checked={workflowCompleted} onChange={(e) => setWorkflowCompleted(e.target.checked)} />
              </label>

              <label className="flex items-center justify-between pt-3 cursor-pointer">
                <div className="space-y-0.5 pr-4">
                  <span className="font-semibold text-white">Workflow Failures</span>
                  <span className="text-slate-400">Immediate alert when a workflow execution fails.</span>
                </div>
                <input type="checkbox" checked={workflowFailed} onChange={(e) => setWorkflowFailed(e.target.checked)} />
              </label>

              <label className="flex items-center justify-between pt-3 cursor-pointer">
                <div className="space-y-0.5 pr-4">
                  <span className="font-semibold text-white">Document Processing</span>
                  <span className="text-slate-400">Notify when RAG chunking and Qdrant indexing complete.</span>
                </div>
                <input type="checkbox" checked={documentProcessed} onChange={(e) => setDocumentProcessed(e.target.checked)} />
              </label>
            </div>
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
