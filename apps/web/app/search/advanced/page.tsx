'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { searchSubnav } from '@/services/search.service';
import type { DateRangeFilter, ResearchDepth, SearchMode } from '@/lib/search-engine';
import { ArrowRight, Globe, Sliders } from 'lucide-react';

export default function SearchAdvancedPage() {
  const router = useRouter();
  const [keyword, setKeyword] = useState('');
  const [mode, setMode] = useState<SearchMode>('all');
  const [dateRange, setDateRange] = useState<DateRangeFilter>('30d');
  const [domains, setDomains] = useState('');
  const [depth, setDepth] = useState<ResearchDepth>('standard');
  const [withResearch, setWithResearch] = useState(true);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (keyword.trim().length < 2) return;
    const qs = new URLSearchParams({
      q: keyword.trim(),
      mode,
      dateRange,
      depth,
    });
    if (domains.trim()) qs.set('domains', domains.trim());
    if (withResearch) qs.set('research', '1');
    router.push(`/search/results?${qs.toString()}`);
  };

  return (
    <ModuleLayout
      title="Advanced Search & Research Filters"
      subtitle="Refine external web + workspace queries with domain allowlists, publication timeframes, and synthesis depth"
      subnav={searchSubnav}
    >
      <form onSubmit={handleSubmit} className="max-w-3xl space-y-6">
        <div className="p-4 sm:p-6 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Sliders className="w-4 h-4 text-indigo-400" /> Search Parameters
          </h3>

          <div>
            <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-1.5">
              Query or Topic
            </label>
            <input
              type="text"
              required
              minLength={2}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="e.g. Low-cost smart irrigation soil moisture LoRa telemetry"
              className="w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-1.5">
                Retrieval Source Scope
              </label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as SearchMode)}
                className="w-full px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white"
              >
                <option value="all">All (External + Workspace)</option>
                <option value="workspace">Workspace Only (RAG + Memory + KG)</option>
                <option value="external">External Web Providers</option>
                <option value="semantic">Semantic Vector Search</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-1.5">
                Time Range
              </label>
              <select
                value={dateRange}
                onChange={(e) => setDateRange(e.target.value as DateRangeFilter)}
                className="w-full px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white"
              >
                <option value="all">Any Time</option>
                <option value="24h">Last 24 Hours</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
                <option value="1y">Last Year</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-1.5">
                Allowed Domains (comma-separated)
              </label>
              <input
                type="text"
                value={domains}
                onChange={(e) => setDomains(e.target.value)}
                placeholder="arxiv.org, ieee.org, fao.org"
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-1.5">
                Research Depth
              </label>
              <select
                value={depth}
                onChange={(e) => setDepth(e.target.value as ResearchDepth)}
                className="w-full px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white"
              >
                <option value="brief">Brief Synthesis</option>
                <option value="standard">Standard Research Brief</option>
                <option value="deep">Deep Technical Synthesis</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300 pt-1">
            <input
              type="checkbox"
              checked={withResearch}
              onChange={(e) => setWithResearch(e.target.checked)}
              className="accent-indigo-600"
            />
            Generate grounded Research Brief separating Retrieved Facts, Assumptions, and Model Analysis
          </label>
        </div>

        <button
          type="submit"
          className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs sm:text-sm font-semibold text-white inline-flex items-center gap-2"
        >
          <Globe className="w-4 h-4" />
          Execute Filtered Search <ArrowRight className="w-4 h-4" />
        </button>
      </form>
    </ModuleLayout>
  );
}
