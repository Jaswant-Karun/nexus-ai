'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { authFetch } from '@/lib/auth-fetch';
import { Database, Save, CheckCircle2, AlertCircle } from 'lucide-react';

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

export default function StorageSettingsPage() {
  const [vectorBackend, setVectorBackend] = useState<'pgvector' | 'qdrant' | 'pinecone' | 'weaviate'>('qdrant');
  const [chunkSize, setChunkSize] = useState(512);
  const [chunkOverlap, setChunkOverlap] = useState(64);
  const [autoReindex, setAutoReindex] = useState(true);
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
            storage: {
              vectorBackend: 'pgvector' | 'qdrant' | 'pinecone' | 'weaviate';
              chunkSize: number;
              chunkOverlap: number;
              autoReindex: boolean;
            };
          };
        };
        error?: string;
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || `Failed to load storage settings (${res.status})`);
      }
      setCanEdit(json.data.canEdit);
      setVectorBackend(json.data.preferences.storage.vectorBackend);
      setChunkSize(json.data.preferences.storage.chunkSize);
      setChunkOverlap(json.data.preferences.storage.chunkOverlap);
      setAutoReindex(json.data.preferences.storage.autoReindex);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load storage settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async () => {
    if (saving || !canEdit) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const res = await authFetch('/api/settings/organization', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storage: { vectorBackend, chunkSize, chunkOverlap, autoReindex },
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to save storage settings (${res.status})`);
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save storage settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModuleLayout
      title="Storage & Vector Engine Configuration"
      subtitle="Configure organization-wide document chunking and vector store preferences in PostgreSQL"
      subnav={settingsSubnav}
      actions={
        <button
          type="button"
          disabled={loading || saving || !canEdit}
          onClick={() => void handleSave()}
          className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-all shadow-md shadow-indigo-600/30 flex items-center gap-1.5"
        >
          <Save className="w-3.5 h-3.5" /> {saving ? 'Saving…' : canEdit ? 'Save Storage Config' : 'Admin Only'}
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
            Storage configuration persisted to PostgreSQL.
          </div>
        )}

        {loading ? (
          <div className="p-8 rounded-2xl border border-slate-800 bg-slate-900/60 text-center text-xs text-slate-400">
            Loading storage configuration…
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-5 text-xs">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Database className="w-4 h-4 text-indigo-400" /> Vector Database Backend
            </h3>

            <div className="space-y-1.5">
              <label className="text-slate-300 font-medium block">Embedding Vector Store Engine</label>
              <select
                value={vectorBackend}
                disabled={!canEdit}
                onChange={(e) => setVectorBackend(e.target.value as typeof vectorBackend)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white disabled:opacity-60"
              >
                <option value="qdrant">Qdrant Vector Database (Active Default)</option>
                <option value="pgvector">PostgreSQL + pgvector</option>
                <option value="pinecone">Pinecone Serverless</option>
                <option value="weaviate">Weaviate Enterprise Cluster</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="space-y-1.5">
                <label className="text-slate-300 font-medium block">Chunk Size (Tokens)</label>
                <input
                  type="number"
                  min={128}
                  max={4096}
                  disabled={!canEdit}
                  value={chunkSize}
                  onChange={(e) => setChunkSize(parseInt(e.target.value, 10) || 512)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white disabled:opacity-60"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-slate-300 font-medium block">Chunk Overlap (Tokens)</label>
                <input
                  type="number"
                  min={0}
                  max={1024}
                  disabled={!canEdit}
                  value={chunkOverlap}
                  onChange={(e) => setChunkOverlap(parseInt(e.target.value, 10) || 64)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white disabled:opacity-60"
                />
              </div>
            </div>

            <label className="flex items-center justify-between pt-3 border-t border-slate-800 cursor-pointer">
              <div>
                <span className="font-semibold text-white block">Automatic Background Re-indexing</span>
                <span className="text-slate-400">Automatically queue Qdrant vector indexing on file upload.</span>
              </div>
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={autoReindex}
                onChange={(e) => setAutoReindex(e.target.checked)}
              />
            </label>
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
