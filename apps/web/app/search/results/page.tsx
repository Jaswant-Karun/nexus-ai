'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { searchService, searchSubnav } from '@/services/search.service';
import type {
  DateRangeFilter,
  ResearchDepth,
  ResearchReportResponse,
  SearchExecutionResponse,
  SearchMode,
} from '@/lib/search-engine';
import {
  AlertTriangle,
  Bookmark,
  Calendar,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileCheck2,
  Globe,
  Loader2,
  Search as SearchIcon,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

function SearchResultsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get('q') || '';
  const initialMode = (searchParams.get('mode') as SearchMode | null) || 'all';
  const initialDate = (searchParams.get('dateRange') as DateRangeFilter | null) || 'all';
  const initialDomains = searchParams.get('domains') || '';
  const initialDepth = (searchParams.get('depth') as ResearchDepth | null) || 'standard';
  const autoResearch = searchParams.get('research') === '1';

  const [queryInput, setQueryInput] = useState(initialQuery);
  const [mode, setMode] = useState<SearchMode>(initialMode);
  const [dateRange, setDateRange] = useState<DateRangeFilter>(initialDate);
  const [domainsInput, setDomainsInput] = useState(initialDomains);
  const [depth, setDepth] = useState<ResearchDepth>(initialDepth);

  const [loading, setLoading] = useState(false);
  const [researchLoading, setResearchLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchData, setSearchData] = useState<SearchExecutionResponse | null>(null);
  const [researchData, setResearchData] = useState<ResearchReportResponse | null>(null);
  const [expandedEvidence, setExpandedEvidence] = useState<Record<string, boolean>>({});
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const runSearch = useCallback(async (q: string, m: SearchMode, dr: DateRangeFilter, doms: string) => {
    if (q.trim().length < 2) return;
    setLoading(true);
    setError(null);
    setResearchData(null);
    try {
      const allowedDomains = doms
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await searchService.search({
        query: q.trim(),
        mode: m,
        dateRange: dr,
        allowedDomains,
      });
      if (!res.success || !res.data) {
        setError(res.error || 'Search failed.');
        setSearchData(null);
      } else {
        setSearchData(res.data);
      }
    } catch {
      setError('Unable to reach search API.');
    } finally {
      setLoading(false);
    }
  }, []);

  const runResearch = useCallback(async (q: string, m: SearchMode, dr: DateRangeFilter, doms: string, d: ResearchDepth) => {
    if (q.trim().length < 2) return;
    setResearchLoading(true);
    setError(null);
    try {
      const allowedDomains = doms
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await searchService.research({
        query: q.trim(),
        mode: m,
        dateRange: dr,
        allowedDomains,
        depth: d,
      });
      if (!res.success || !res.data) {
        setError(res.error || 'Research synthesis failed.');
      } else {
        setResearchData(res.data);
        setSearchData({
          query: res.data.topic,
          mode: res.data.mode,
          providerUsed: res.data.modelAnalysis.providerUsed ?? null,
          providerStatus: res.data.providerStatus,
          attempts: res.data.providerAttempts,
          results: res.data.citations,
          evidence: res.data.evidence,
          duplicatesRemoved: res.data.duplicatesRemoved,
          invalidUrlsRejected: res.data.invalidUrlsRejected,
          latencyMs: res.data.latencyMs,
        });
      }
    } catch {
      setError('Unable to reach research API.');
    } finally {
      setResearchLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialQuery.trim()) return;
    if (autoResearch) {
      void runResearch(initialQuery, initialMode, initialDate, initialDomains, initialDepth);
    } else {
      void runSearch(initialQuery, initialMode, initialDate, initialDomains);
    }
  }, [initialQuery, initialMode, initialDate, initialDomains, initialDepth, autoResearch, runSearch, runResearch]);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (queryInput.trim().length < 2) return;
    const qs = new URLSearchParams({ q: queryInput.trim(), mode, dateRange });
    if (domainsInput.trim()) qs.set('domains', domainsInput.trim());
    router.replace(`/search/results?${qs.toString()}`);
    void runSearch(queryInput, mode, dateRange, domainsInput);
  };

  const handleSaveQuery = async () => {
    if (queryInput.trim().length < 2) return;
    const res = await searchService.saveQuery({
      title: queryInput.trim(),
      query: queryInput.trim(),
      mode,
      filters: { dateRange, allowedDomains: domainsInput },
    });
    setSavedNotice(res.success ? 'Query saved to your workspace.' : res.error || 'Failed to save query.');
  };

  return (
    <div className="space-y-6">
      {/* Search Controls */}
      <form onSubmit={handleFormSubmit} className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <SearchIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Search topic or research question..."
              className="w-full pl-10 pr-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white focus:outline-none focus:border-indigo-500"
            />
          </div>
          <button
            type="submit"
            disabled={loading || queryInput.trim().length < 2}
            className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold text-white shrink-0"
          >
            {loading ? 'Searching...' : 'Search'}
          </button>
          <button
            type="button"
            disabled={researchLoading || queryInput.trim().length < 2}
            onClick={() => void runResearch(queryInput, mode, dateRange, domainsInput, depth)}
            className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center justify-center gap-1.5 shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {researchLoading ? 'Synthesizing...' : 'Research Brief'}
          </button>
          <button
            type="button"
            disabled={queryInput.trim().length < 2}
            onClick={() => void handleSaveQuery()}
            className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center justify-center gap-1 shrink-0"
            title="Save Query"
          >
            <Bookmark className="w-3.5 h-3.5" /> Save
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as SearchMode)}
            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-200"
          >
            <option value="all">Mode: All (External + Workspace)</option>
            <option value="workspace">Mode: Workspace Only</option>
            <option value="external">Mode: External Web Only</option>
            <option value="semantic">Mode: Semantic Hybrid</option>
          </select>
          <select
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as DateRangeFilter)}
            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-200"
          >
            <option value="all">Timeframe: Any Time</option>
            <option value="24h">Past 24 Hours</option>
            <option value="7d">Past 7 Days</option>
            <option value="30d">Past 30 Days</option>
            <option value="1y">Past Year</option>
          </select>
          <select
            value={depth}
            onChange={(e) => setDepth(e.target.value as ResearchDepth)}
            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-200"
          >
            <option value="brief">Research Depth: Brief</option>
            <option value="standard">Research Depth: Standard</option>
            <option value="deep">Research Depth: Deep</option>
          </select>
        </div>
      </form>

      {savedNotice && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
          {savedNotice}
        </div>
      )}

      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2">
          <span>{error}</span>
          <button
            onClick={() => void runSearch(queryInput, mode, dateRange, domainsInput)}
            className="underline font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {searchData?.warning && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{searchData.warning}</span>
        </div>
      )}

      {(loading || researchLoading) && (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin" />
          {researchLoading ? 'Synthesizing source-grounded research brief...' : 'Running normalized search pipeline...'}
        </div>
      )}

      {/* Grounded Research Synthesis Panel */}
      {!researchLoading && researchData && (
        <div className="p-4 sm:p-6 rounded-2xl bg-slate-900/80 border border-indigo-500/30 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-cyan-400" />
              Source-Grounded Research Brief
            </h2>
            <span className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
              {researchData.citations.length} citations • {researchData.modelAnalysis.analysisMode}
            </span>
          </div>

          <div className="text-xs sm:text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">
            {researchData.summary}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* 1. Retrieved Facts */}
            <div className="p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/20 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" /> Retrieved Facts ({researchData.retrievedFacts.length})
              </h3>
              {researchData.retrievedFacts.length === 0 ? (
                <p className="text-xs text-slate-400">No verified external or document facts retrieved.</p>
              ) : (
                <ul className="space-y-2">
                  {researchData.retrievedFacts.map((fact, idx) => (
                    <li key={idx} className="text-xs text-slate-200 leading-relaxed">
                      {fact.statement}{' '}
                      <span className="inline-flex flex-wrap gap-1 ml-1">
                        {fact.citationIndices.map((cIdx) => (
                          <a
                            key={cIdx}
                            href={`#citation-${cIdx}`}
                            className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[10px]"
                          >
                            [{cIdx}]
                          </a>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* 2. Assumptions & Data Gaps */}
            <div className="p-4 rounded-xl bg-amber-500/5 border border-amber-500/20 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" /> Assumptions & Gaps ({researchData.assumptions.length})
              </h3>
              {researchData.assumptions.length === 0 ? (
                <p className="text-xs text-slate-400">No explicit metadata gaps flagged.</p>
              ) : (
                <ul className="space-y-1.5 list-disc pl-4 text-xs text-amber-100/90">
                  {researchData.assumptions.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
              )}
            </div>

            {/* 3. Model-Generated Analysis */}
            <div className="p-4 rounded-xl bg-indigo-500/5 border border-indigo-500/20 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4" /> Model Analysis
              </h3>
              <p className="text-xs text-slate-200 leading-relaxed">{researchData.modelAnalysis.synthesis}</p>
              {researchData.modelAnalysis.followUps.length > 0 && (
                <div className="pt-2 border-t border-indigo-500/20 space-y-1">
                  <span className="text-[10px] uppercase text-indigo-400 font-semibold">Follow-Up Questions</span>
                  {researchData.modelAnalysis.followUps.map((q, i) => (
                    <button
                      key={i}
                      onClick={() => {
                        setQueryInput(q);
                        void runResearch(q, mode, dateRange, domainsInput, depth);
                      }}
                      className="block text-left text-[11px] text-cyan-300 hover:underline"
                    >
                      → {q}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Telemetry Strip */}
      {!loading && searchData && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span>
            Showing <strong className="text-slate-200">{searchData.results.length}</strong> normalized source(s) in{' '}
            {searchData.latencyMs}ms
          </span>
          <div className="flex flex-wrap gap-2 text-[11px]">
            <span>Provider: {searchData.providerUsed ?? searchData.providerStatus}</span>
            {searchData.duplicatesRemoved > 0 && <span>• {searchData.duplicatesRemoved} duplicates removed</span>}
            {searchData.invalidUrlsRejected > 0 && <span>• {searchData.invalidUrlsRejected} invalid URLs rejected</span>}
          </div>
        </div>
      )}

      {/* Readable Source Cards & Citations */}
      {!loading && searchData && searchData.results.length === 0 ? (
        <div className="p-10 text-center rounded-2xl bg-slate-900/40 border border-slate-800 space-y-2">
          <Globe className="w-8 h-8 text-slate-600 mx-auto" />
          <p className="text-sm text-slate-300 font-medium">No verified sources matched your query</p>
          <p className="text-xs text-slate-500">
            Configure an external search provider API key or broaden your workspace query.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {searchData?.results.map((r) => {
            const ev = searchData.evidence.find((e) => e.citationIndex === r.citationIndex);
            const isOpen = Boolean(expandedEvidence[r.id]);
            const isExternal = r.url.startsWith('http://') || r.url.startsWith('https://');
            return (
              <div
                key={r.id}
                id={`citation-${r.citationIndex}`}
                className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-mono font-bold">
                      [{r.citationIndex}]
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 uppercase font-semibold">
                      {r.sourceType}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
                      {r.domain}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-950 text-slate-400 border border-slate-800 flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      {r.publishedAt ? new Date(r.publishedAt).toLocaleDateString() : 'Date not reported'}
                    </span>
                  </div>
                  <span className="text-emerald-400 font-mono">{(r.relevanceScore * 100).toFixed(0)}% match</span>
                </div>

                {isExternal ? (
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm sm:text-base font-bold text-white hover:text-indigo-300 break-words"
                  >
                    {r.title} <ExternalLink className="w-4 h-4 shrink-0 text-slate-400" />
                  </a>
                ) : (
                  <Link
                    href={r.url}
                    className="inline-flex items-center gap-1.5 text-sm sm:text-base font-bold text-white hover:text-indigo-300 break-words"
                  >
                    {r.title} <ExternalLink className="w-4 h-4 shrink-0 text-slate-400" />
                  </Link>
                )}

                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed break-words">{r.snippet}</p>

                <div className="text-[11px] text-slate-500 truncate">{r.url}</div>

                {ev && (
                  <div className="pt-2 border-t border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => setExpandedEvidence((prev) => ({ ...prev, [r.id]: !isOpen }))}
                      className="text-xs font-medium text-cyan-300 flex items-center gap-1"
                    >
                      {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      Extracted Evidence Quote
                    </button>
                    {isOpen && (
                      <div className="mt-2 p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300 space-y-1">
                        <p className="italic">&ldquo;{ev.quote}&rdquo;</p>
                        {ev.matchedTerms.length > 0 && (
                          <div className="text-[10px] text-slate-500">
                            Matched terms: {ev.matchedTerms.join(', ')}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function SearchResultsPage() {
  return (
    <ModuleLayout
      title="Search Results & Citations"
      subtitle="Normalized multi-source hits with deduplication, provenance metadata, evidence extraction, and research synthesis"
      subnav={searchSubnav}
    >
      <Suspense fallback={<div className="p-8 text-xs text-slate-400">Loading search workspace...</div>}>
        <SearchResultsContent />
      </Suspense>
    </ModuleLayout>
  );
}
