'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { memorySubnav } from '@/app/memory/page';
import { memoryService, type MemoryRecord } from '@/services/memory.service';
import { ArrowUpRight, Clock, Loader2, Trash2 } from 'lucide-react';

export default function SessionMemoryPage() {
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState('');
  const [ttlHours, setTtlHours] = useState(4);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [working, session, convo] = await Promise.all([
        memoryService.list({ scope: 'working' }),
        memoryService.list({ scope: 'session' }),
        memoryService.list({ scope: 'conversation' }),
      ]);
      const combined = [...(working.data ?? []), ...(session.data ?? []), ...(convo.data ?? [])];
      combined.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setMemories(combined);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAddWorking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) return;
    await memoryService.create({
      content: note.trim(),
      scope: 'working',
      ttlHours,
      importance: 6,
    });
    setNote('');
    await load();
  };

  return (
    <ModuleLayout
      title="Working & Session Memory"
      subtitle="Short-term active task buffer with automatic TTL expiration and promotion to long-term memory"
      subnav={memorySubnav}
    >
      <div className="space-y-6">
        <form onSubmit={handleAddWorking} className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Capture short-term working state (automatically expires after TTL)..."
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs sm:text-sm text-slate-100"
          />
          <select
            value={ttlHours}
            onChange={(e) => setTtlHours(Number(e.target.value))}
            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"
          >
            <option value={1}>1 Hour TTL</option>
            <option value={4}>4 Hours TTL</option>
            <option value={24}>24 Hours TTL</option>
          </select>
          <button
            type="submit"
            disabled={!note.trim()}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold text-white"
          >
            Add Working Note
          </button>
        </form>

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading short-term buffers...
          </div>
        ) : memories.length === 0 ? (
          <div className="p-8 text-center rounded-2xl bg-slate-900/40 border border-slate-800 text-xs text-slate-500">
            No active working or conversation memories.
          </div>
        ) : (
          <div className="space-y-3">
            {memories.map((m) => (
              <div
                key={m.id}
                className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold">
                    <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 uppercase">
                      {m.scope}
                    </span>
                    {m.expiresAt && (
                      <span className="text-slate-400 flex items-center gap-1">
                        <Clock className="w-3 h-3" /> Expires {new Date(m.expiresAt).toLocaleString()}
                      </span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm text-slate-200">{m.content}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={async () => {
                      await memoryService.create({
                        content: m.content,
                        scope: 'long_term',
                        importance: 8,
                        approved: true,
                      });
                      await load();
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-[11px] text-indigo-300 flex items-center gap-1"
                  >
                    <ArrowUpRight className="w-3 h-3" /> Promote
                  </button>
                  <button
                    onClick={async () => {
                      await memoryService.remove(m.id);
                      await load();
                    }}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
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
