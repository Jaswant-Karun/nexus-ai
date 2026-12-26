'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { authFetch } from '@/lib/auth-fetch';
import { Key, Plus, Trash2, Copy, Check, RefreshCw, AlertCircle } from 'lucide-react';

const profileSubnav = [
  { label: 'Profile Overview', href: '/profile' },
  { label: 'Account Details', href: '/profile/account' },
  { label: 'Security & 2FA', href: '/profile/security' },
  { label: 'Preferences', href: '/profile/preferences' },
  { label: 'Billing & Plan', href: '/profile/billing' },
  { label: 'Personal API Keys', href: '/profile/api-keys' },
];

interface ApiTokenItem {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export default function ProfileApiKeysPage() {
  const [keys, setKeys] = useState<ApiTokenItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [newSecret, setNewSecret] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadTokens = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/tokens');
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: ApiTokenItem[];
        error?: string;
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to load API tokens (${res.status})`);
      }
      setKeys(json.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load API tokens');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating || !newName.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const res = await authFetch('/api/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName.trim(),
          scopes: ['agents:execute', 'chat:write', 'workflows:run'],
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: ApiTokenItem & { secret?: string };
        error?: string;
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || `Failed to generate token (${res.status})`);
      }
      setNewSecret(json.data.secret ?? null);
      setNewName('');
      setShowCreate(false);
      await loadTokens();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create token');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    if (revokingId) return;
    setRevokingId(id);
    setError(null);
    try {
      const res = await authFetch(`/api/tokens?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to revoke token (${res.status})`);
      }
      await loadTokens();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke token');
    } finally {
      setRevokingId(null);
    }
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <ModuleLayout
      title="Personal Developer Access Tokens"
      subtitle="Generate hashed personal API tokens for CLI toolchains, curl scripts, and SDK development"
      subnav={profileSubnav}
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadTokens()}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
            title="Refresh"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-all shadow flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> Generate Token
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {error && (
          <div className="p-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </span>
            <button
              type="button"
              onClick={() => void loadTokens()}
              className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {newSecret && (
          <div className="p-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 space-y-2">
            <p className="text-xs font-semibold text-emerald-300">
              Token generated — copy it now. It will not be shown again.
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 font-mono text-xs bg-slate-950 text-emerald-200 px-3 py-2 rounded-xl border border-emerald-500/20 break-all">
                {newSecret}
              </code>
              <button
                type="button"
                onClick={() => handleCopy('new', newSecret)}
                className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shrink-0"
              >
                {copiedId === 'new' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        )}

        {showCreate && (
          <form onSubmit={handleCreate} className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Token name (e.g. Local CLI)"
              required
              className="flex-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white focus:border-indigo-500 outline-none"
            />
            <button
              type="submit"
              disabled={creating || !newName.trim()}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold"
            >
              {creating ? 'Creating…' : 'Create Token'}
            </button>
          </form>
        )}

        {loading ? (
          <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-xs text-slate-400">
            Loading tokens…
          </div>
        ) : keys.length === 0 ? (
          <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-xs text-slate-400">
            No active API tokens. Click &quot;Generate Token&quot; to create one.
          </div>
        ) : (
          keys.map((k) => (
            <div
              key={k.id}
              className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 hover:border-slate-700 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <Key className="w-4 h-4 text-indigo-400" />
                  <h4 className="text-sm font-bold text-white">{k.name}</h4>
                </div>
                <div className="font-mono text-xs text-slate-400 bg-slate-950 px-2.5 py-1 rounded border border-slate-800 inline-block mt-1">
                  {k.prefix}
                </div>
                <div className="text-xs text-slate-500 mt-2">
                  Created {new Date(k.createdAt).toLocaleDateString()} •{' '}
                  {k.lastUsedAt ? `Last used ${new Date(k.lastUsedAt).toLocaleString()}` : 'Never used'}
                </div>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-center">
                <button
                  type="button"
                  onClick={() => handleCopy(k.id, k.prefix)}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                  title="Copy Prefix"
                >
                  {copiedId === k.id ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  disabled={revokingId === k.id}
                  onClick={() => void handleRevoke(k.id)}
                  className="p-2 rounded-xl text-slate-500 hover:text-rose-400 hover:bg-slate-800 disabled:opacity-50 transition-colors"
                  title="Revoke Token"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </ModuleLayout>
  );
}
