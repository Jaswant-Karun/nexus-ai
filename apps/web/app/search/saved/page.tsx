'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  searchService,
  searchSubnav,
  type SavedSearchRecord,
} from '@/services/search.service';
import { ArrowUpRight, Bookmark, Loader2, Plus, Trash2 } from 'lucide-react';

export default function SearchSavedPage() {
  const [list, setList] = useState<SavedSearchRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('all');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await searchService.listSaved();
      if (res.success) setList(res.data ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 2) return;
    await searchService.saveQuery({
      title: title.trim() || query.trim(),
      query: query.trim(),
      mode,
    });
    setTitle('');
    setQuery('');
    await load();
  };

  return (
    <ModuleLayout
      title="Saved Search & Research Queries"
      subtitle="Reusable workspace queries persisted in PostgreSQL"
      subnav={searchSubnav}
    >
      <div className="space-y-6">
        <form onSubmit={handleSave} className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Label (optional)"
            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Query string..."
            className="sm:col-span-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
          />
          <div className="flex gap-2">
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              className="px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"
            >
              <option value="all">all</option>
              <option value="workspace">workspace</option>
              <option value="external">external</option>
            </select>
            <button
              type="submit"
              disabled={query.trim().length < 2}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Save
            </button>
          </div>
        </form>

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading saved queries...
          </div>
        ) : list.length === 0 ? (
          <div className="p-10 text-center rounded-2xl bg-slate-900/40 border border-slate-800 text-xs text-slate-500">
            No saved search queries yet.
          </div>
        ) : (
          <div className="space-y-3">
            {list.map((item) => (
              <div
                key={item.id}
                className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <Bookmark className="w-4 h-4 text-amber-400 shrink-0" />
                    <h4 className="text-sm font-bold text-white truncate">{item.title}</h4>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span className="font-mono text-indigo-300 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                      mode:{item.mode}
                    </span>
                    <span className="truncate max-w-md">{item.query}</span>
                    <span>• {new Date(item.createdAt).toLocaleDateString()}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={async () => {
                      await searchService.removeSaved(item.id);
                      await load();
                    }}
                    className="p-2 rounded-xl text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  <Link
                    href={`/search/results?q=${encodeURIComponent(item.query)}&mode=${item.mode}`}
                    className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1"
                  >
                    Execute <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
