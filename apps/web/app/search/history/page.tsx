'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  searchService,
  searchSubnav,
  type SearchHistoryRecord,
} from '@/services/search.service';
import { ArrowUpRight, Clock, Loader2, Trash2 } from 'lucide-react';

export default function SearchHistoryPage() {
  const [history, setHistory] = useState<SearchHistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await searchService.listHistory();
      if (res.success) {
        setHistory(res.data ?? []);
      } else {
        setError(res.error || 'Failed to load search history.');
      }
    } catch {
      setError('Unable to reach history API.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleClear = async () => {
    await searchService.clearHistory();
    setHistory([]);
  };

  return (
    <ModuleLayout
      title="Search & Research Usage History"
      subtitle="PostgreSQL-logged searches and grounded research syntheses scoped to your account"
      subnav={searchSubnav}
      actions={
        <button
          onClick={() => void handleClear()}
          disabled={history.length === 0}
          className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-40 text-slate-300 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
        >
          <Trash2 className="w-3.5 h-3.5" /> Clear History
        </button>
      }
    >
      <div className="space-y-4">
        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading usage log...
          </div>
        ) : history.length === 0 ? (
          <div className="p-10 text-center rounded-2xl bg-slate-900/40 border border-slate-800 text-xs text-slate-500">
            No search history recorded yet.
          </div>
        ) : (
          history.map((item) => (
            <div
              key={item.id}
              className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3 min-w-0">
                <Clock className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <Link
                    href={`/search/results?q=${encodeURIComponent(item.query)}&mode=${item.mode}${item.kind === 'research' ? '&research=1' : ''}`}
                    className="text-sm font-semibold text-white hover:text-indigo-300 break-words"
                  >
                    {item.query}
                  </Link>
                  <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap gap-2">
                    <span className="uppercase">{item.kind}</span>
                    <span>• mode: {item.mode}</span>
                    <span>• provider: {item.providerUsed ?? item.status}</span>
                    <span>• {item.resultCount} results ({item.latencyMs}ms)</span>
                    <span>• {new Date(item.createdAt).toLocaleString()}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={async () => {
                    await searchService.clearHistory(item.id);
                    await load();
                  }}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <Link
                  href={`/search/results?q=${encodeURIComponent(item.query)}&mode=${item.mode}`}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-indigo-600 text-slate-300 hover:text-white"
                >
                  <ArrowUpRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          ))
        )}
      </div>
    </ModuleLayout>
  );
}
