'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  searchService,
  searchSubnav,
  type SavedSearchRecord,
  type SearchHistoryRecord,
} from '@/services/search.service';
import type { SearchMode } from '@/lib/search-engine';
import {
  Search as SearchIcon,
  Sparkles,
  Database,
  ArrowRight,
  Layers,
  Globe,
  Clock,
  Bookmark,
} from 'lucide-react';

export default function SearchHubPage() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<SearchMode>('all');
  const [recent, setRecent] = useState<SearchHistoryRecord[]>([]);
  const [saved, setSaved] = useState<SavedSearchRecord[]>([]);

  useEffect(() => {
    void Promise.all([searchService.listHistory(), searchService.listSaved()])
      .then(([histRes, savedRes]) => {
        if (histRes.success && Array.isArray(histRes.data)) setRecent(histRes.data.slice(0, 4));
        if (savedRes.success && Array.isArray(savedRes.data)) setSaved(savedRes.data.slice(0, 4));
      })
      .catch(() => undefined);
  }, []);

  const launch = (research = false) => {
    if (query.trim().length < 2) return;
    router.push(
      `/search/results?q=${encodeURIComponent(query.trim())}&mode=${mode}${research ? '&research=1' : ''}`,
    );
  };

  return (
    <ModuleLayout
      title="Search & Grounded Research Engine"
      subtitle="Unified search across external web providers, Qdrant RAG chunks, workspace memory, knowledge graph, and projects"
      subnav={searchSubnav}
    >
      <div className="max-w-3xl mx-auto py-6 sm:py-10 space-y-8">
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-xs font-semibold text-indigo-400">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Normalized Sources • Deduplication • Citation Traceability</span>
          </div>
          <h2 className="text-2xl sm:text-4xl font-extrabold text-white">
            Search & Verify Evidence Across Sources
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 max-w-xl mx-auto leading-relaxed">
            Execute normalized external web search + hybrid workspace retrieval, extract evidence snippets, and generate source-grounded research briefs separating retrieved facts, assumptions, and model analysis.
          </p>
        </div>

        {/* Search Bar + Mode Selector */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            launch(false);
          }}
          className="space-y-3"
        >
          <div className="flex flex-wrap justify-center gap-2">
            {(
              [
                { id: 'all', label: 'All Sources (Web + Workspace)' },
                { id: 'workspace', label: 'Workspace Only' },
                { id: 'external', label: 'External Web' },
                { id: 'semantic', label: 'Semantic Hybrid' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMode(opt.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                  mode === opt.id
                    ? 'bg-indigo-600 border-indigo-500 text-white'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <SearchIcon className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Enter research topic, architecture question, or entity..."
              className="w-full pl-12 pr-4 py-3.5 sm:py-4 bg-slate-900/90 border border-slate-700/80 rounded-2xl text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              autoFocus
            />
          </div>

          <div className="flex flex-col sm:flex-row justify-center gap-2.5">
            <button
              type="submit"
              disabled={query.trim().length < 2}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5"
            >
              Run Search <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={query.trim().length < 2}
              onClick={() => launch(true)}
              className="px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5"
            >
              <Globe className="w-4 h-4" /> Search + Grounded Research Brief
            </button>
          </div>
        </form>

        {/* Live Recent & Saved Queries */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
              <span className="flex items-center gap-1.5"><Clock className="w-3.5 h-3.5 text-slate-400" /> Recent Searches</span>
              <Link href="/search/history" className="text-indigo-400 hover:underline">View all</Link>
            </div>
            {recent.length === 0 ? (
              <p className="text-xs text-slate-500">No recent searches logged yet.</p>
            ) : (
              recent.map((item) => (
                <Link
                  key={item.id}
                  href={`/search/results?q=${encodeURIComponent(item.query)}&mode=${item.mode}`}
                  className="block p-2.5 rounded-xl bg-slate-950 border border-slate-800/80 hover:border-slate-700 text-xs text-slate-200 truncate"
                >
                  {item.query} <span className="text-slate-500">({item.resultCount} hits)</span>
                </Link>
              ))
            )}
          </div>

          <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
              <span className="flex items-center gap-1.5"><Bookmark className="w-3.5 h-3.5 text-amber-400" /> Saved Queries</span>
              <Link href="/search/saved" className="text-indigo-400 hover:underline">Manage</Link>
            </div>
            {saved.length === 0 ? (
              <p className="text-xs text-slate-500">No saved queries yet.</p>
            ) : (
              saved.map((item) => (
                <Link
                  key={item.id}
                  href={`/search/results?q=${encodeURIComponent(item.query)}&mode=${item.mode}`}
                  className="block p-2.5 rounded-xl bg-slate-950 border border-slate-800/80 hover:border-slate-700 text-xs text-slate-200 truncate"
                >
                  {item.title}
                </Link>
              ))
            )}
          </div>
        </div>

        {/* Navigation Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Link
            href="/search/semantic"
            className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 hover:border-slate-700 transition-all group"
          >
            <Database className="w-5 h-5 text-indigo-400 mb-2" />
            <h3 className="text-sm font-bold text-white group-hover:text-indigo-300">Semantic Document RAG Search</h3>
            <p className="text-xs text-slate-400 mt-1">Hybrid Qdrant vector + lexical retrieval with reranking across uploaded documents.</p>
          </Link>

          <Link
            href="/search/advanced"
            className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 hover:border-slate-700 transition-all group"
          >
            <Layers className="w-5 h-5 text-violet-400 mb-2" />
            <h3 className="text-sm font-bold text-white group-hover:text-indigo-300">Parametric Domain & Date Filters</h3>
            <p className="text-xs text-slate-400 mt-1">Filter external and workspace retrieval by domain allowlists, timeframe, and synthesis depth.</p>
          </Link>
        </div>
      </div>
    </ModuleLayout>
  );
}
