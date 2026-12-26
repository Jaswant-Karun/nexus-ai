'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { authFetch } from '@/lib/auth-fetch';
import { Key, Plus, Copy, Check, Trash2, ShieldAlert, AlertCircle } from 'lucide-react';

const devSubnav = [
  { label: 'Developer Portal', href: '/developer' },
  { label: 'API Reference', href: '/developer/api-docs' },
  { label: 'SDKs & Libraries', href: '/developer/sdk' },
  { label: 'API Playground', href: '/developer/playground' },
  { label: 'Webhooks', href: '/developer/webhooks' },
  { label: 'API Keys', href: '/developer/api-keys' },
  { label: 'Developer Logs', href: '/developer/logs' },
];

interface TokenRecord {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export default function DeveloperApiKeysPage() {
  const [keys, setKeys] = useState<TokenRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newKeyName, setNewKeyName] = useState('');
  const [scope, setScope] = useState('agents:execute');
  const [isGenerating, setIsGenerating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);

  const loadKeys = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/tokens');
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: TokenRecord[];
        error?: string;
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to load API keys (${res.status})`);
      }
      setKeys(json.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load API keys');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadKeys();
  }, [loadKeys]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !newKeyName.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await authFetch('/api/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newKeyName.trim(),
          scopes: scope === 'full_access' ? ['*'] : [scope],
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: TokenRecord & { secret?: string };
        error?: string;
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || `Failed to create API key (${res.status})`);
      }
      setCreatedSecret(json.data.secret ?? null);
      setNewKeyName('');
      setIsGenerating(false);
      await loadKeys();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create API key');
    } finally {
      setSubmitting(false);
    }
  };

  const copyKey = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const deleteKey = async (id: string) => {
    if (revokingId) return;
    setRevokingId(id);
    setError(null);
    try {
      const res = await authFetch(`/api/tokens?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to revoke API key (${res.status})`);
      }
      await loadKeys();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke API key');
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <ModuleLayout
      title="API Keys & Access Tokens"
      subtitle="Manage cryptographic Bearer tokens stored securely in PostgreSQL for SDKs and automated workloads"
      subnav={devSubnav}
      actions={
        <button
          type="button"
          onClick={() => setIsGenerating(!isGenerating)}
          className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-all flex items-center gap-1.5 shadow-md shadow-indigo-600/30"
        >
          <Plus className="w-3.5 h-3.5" /> Create New Key
        </button>
      }
    >
      <div className="space-y-6">
        <div className="p-4 rounded-2xl border border-amber-500/20 bg-amber-500/5 text-amber-300 text-xs flex items-center gap-3">
          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-400" />
          <span>
            API tokens are hashed with SHA-256 on creation. Raw secrets are shown only once at creation time.
          </span>
        </div>

        {error && (
          <div className="p-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </span>
            <button
              type="button"
              onClick={() => void loadKeys()}
              className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {createdSecret && (
          <div className="p-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 space-y-2">
            <p className="text-xs font-semibold text-emerald-300">
              New API key created — copy your secret now:
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 font-mono text-xs bg-slate-950 text-emerald-200 px-3 py-2 rounded-xl border border-emerald-500/20 break-all">
                {createdSecret}
              </code>
              <button
                type="button"
                onClick={() => copyKey(createdSecret, 'new-secret')}
                className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shrink-0"
              >
                {copiedId === 'new-secret' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        )}

        {isGenerating && (
          <form onSubmit={handleGenerate} className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder="Key name (e.g. Production Worker)"
              required
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white focus:border-indigo-500 outline-none"
            />
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white focus:border-indigo-500 outline-none"
            >
              <option value="agents:execute">agents:execute</option>
              <option value="chat:write">chat:write</option>
              <option value="workflows:run">workflows:run</option>
              <option value="full_access">Full Access (*)</option>
            </select>
            <button
              type="submit"
              disabled={submitting || !newKeyName.trim()}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold"
            >
              {submitting ? 'Generating…' : 'Generate Secret'}
            </button>
          </form>
        )}

        {loading ? (
          <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-xs text-slate-400">
            Loading API keys…
          </div>
        ) : keys.length === 0 ? (
          <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-xs text-slate-400">
            No API keys found. Create one above to authenticate external requests.
          </div>
        ) : (
          <div className="space-y-3">
            {keys.map((k) => (
              <div
                key={k.id}
                className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Key className="w-4 h-4 text-indigo-400" />
                    <h3 className="text-sm font-bold text-white">{k.name}</h3>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                      {k.scopes.join(', ') || '*'}
                    </span>
                  </div>
                  <p className="font-mono text-xs text-slate-400">{k.prefix}</p>
                  <p className="text-xs text-slate-500">
                    Created {new Date(k.createdAt).toLocaleDateString()} •{' '}
                    {k.lastUsedAt ? `Last used ${new Date(k.lastUsedAt).toLocaleString()}` : 'Never used'}
                  </p>
                </div>
                <div className="flex items-center gap-2 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => copyKey(k.prefix, k.id)}
                    className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                    title="Copy Prefix"
                  >
                    {copiedId === k.id ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    disabled={revokingId === k.id}
                    onClick={() => void deleteKey(k.id)}
                    className="p-2 rounded-xl text-slate-500 hover:text-rose-400 hover:bg-slate-800 disabled:opacity-50 transition-colors"
                    title="Revoke Key"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
