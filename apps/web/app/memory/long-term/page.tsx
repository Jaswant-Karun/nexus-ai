'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { memorySubnav } from '@/app/memory/page';
import { memoryService, type MemoryRecord } from '@/services/memory.service';
import { Check, Loader2, ShieldCheck, Trash2, Sparkles } from 'lucide-react';

export default function LongTermMemoryPage() {
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fact, setFact] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await memoryService.list({ scope: 'long_term' });
      if (res.success) {
        setMemories(res.data ?? []);
      } else {
        setError(res.error || 'Failed to load long-term memories.');
      }
    } catch {
      setError('Failed to reach memory API.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fact.trim()) return;
    setSaving(true);
    try {
      const res = await memoryService.create({
        content: fact.trim(),
        scope: 'long_term',
        importance: 9,
        approved: true,
      });
      if (res.success) {
        setFact('');
        await load();
      } else {
        setError(res.error || 'Could not add long-term memory.');
      }
    } finally {
      setSaving(false);
    }
  };

  const pending = memories.filter((m) => !m.approved);
  const approved = memories.filter((m) => m.approved);

  return (
    <ModuleLayout
      title="Long-Term User-Approved Memory"
      subtitle="Review suggested long-term facts extracted from conversations and manage approved persistent knowledge"
      subnav={memorySubnav}
    >
      <div className="space-y-6">
        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleAdd} className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={fact}
            onChange={(e) => setFact(e.target.value)}
            placeholder="Add an approved long-term preference or engineering constraint..."
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs sm:text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            disabled={saving || !fact.trim()}
            className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold text-white shrink-0"
          >
            {saving ? 'Saving...' : 'Store Fact'}
          </button>
        </form>

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading long-term facts...
          </div>
        ) : (
          <div className="space-y-6">
            {/* Pending Approval Queue */}
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-amber-300 flex items-center gap-2">
                <Sparkles className="w-4 h-4" /> Pending User Approval ({pending.length})
              </h2>
              {pending.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-900/40 border border-slate-800 text-xs text-slate-500">
                  No unapproved memory candidates waiting in queue.
                </div>
              ) : (
                pending.map((m) => (
                  <div
                    key={m.id}
                    className="p-4 rounded-2xl bg-amber-500/5 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <p className="text-xs sm:text-sm text-slate-200">{m.content}</p>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={async () => {
                          await memoryService.update({ id: m.id, approved: true });
                          await load();
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" /> Approve
                      </button>
                      <button
                        onClick={async () => {
                          await memoryService.remove(m.id);
                          await load();
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-xs text-slate-300 hover:text-rose-300 flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Reject
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Approved Facts */}
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-emerald-300 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4" /> Approved Long-Term Memory ({approved.length})
              </h2>
              {approved.length === 0 ? (
                <div className="p-6 text-center rounded-2xl bg-slate-900/40 border border-slate-800 text-xs text-slate-500">
                  No approved long-term facts yet.
                </div>
              ) : (
                approved.map((m) => (
                  <div
                    key={m.id}
                    className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <p className="text-xs sm:text-sm text-slate-200">{m.content}</p>
                      <div className="text-[11px] text-slate-500 flex flex-wrap gap-3">
                        <span>Importance {m.importance}/10</span>
                        <span>Added {new Date(m.createdAt).toLocaleDateString()}</span>
                        {m.expiresAt && <span>Retention until {new Date(m.expiresAt).toLocaleDateString()}</span>}
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        await memoryService.remove(m.id);
                        await load();
                      }}
                      className="self-start sm:self-center p-2 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
