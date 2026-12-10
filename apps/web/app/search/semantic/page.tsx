'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { Database, Sparkles, Search, AlertCircle } from 'lucide-react';

const searchSubnav = [
  { label: 'Search Home', href: '/search' },
  { label: 'Semantic Search', href: '/search/semantic' },
  { label: 'Document Library', href: '/knowledge' },
  { label: 'Advanced Filters', href: '/search/advanced' },
];

interface SemanticHit {
  chunkId: string;
  documentId: string;
  title: string;
  chunkIndex: number;
  text: string;
  score: number;
  semanticScore: number;
  lexicalScore: number;
  rerankScore?: number;
}

export default function SearchSemanticPage() {
  const [prompt, setPrompt] = useState('');
  const [similarityThreshold, setSimilarityThreshold] = useState(0.2);
  const [mode, setMode] = useState<'hybrid' | 'semantic' | 'keyword'>('hybrid');
  const [rerank, setRerank] = useState(true);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<SemanticHit[]>([]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (prompt.trim().length < 2 || searching) return;
    setSearching(true);
    setError('');
    try {
      const res = await fetch('/api/knowledge/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          query: prompt.trim(),
          mode,
          minScore: similarityThreshold,
          rerank,
          topK: 10,
        }),
      });
      const payload = (await res.json().catch(() => null)) as { hits?: SemanticHit[]; error?: string } | null;
      if (!res.ok) throw new Error(payload?.error ?? `Search failed (${res.status})`);
      setResults(payload?.hits ?? []);
      setSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Semantic search failed.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <ModuleLayout
      title="Semantic & Hybrid Vector Search"
      subtitle="Query Qdrant vector collections and PostgreSQL knowledge chunks with optional cross-encoder reranking"
      subnav={searchSubnav}
      actions={
        <div className="flex items-center gap-2">
          <Link
            href="/knowledge"
            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-all shadow-md shadow-indigo-600/30 flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" /> Document RAG Hub
          </Link>
        </div>
      }
    >
      <div className="space-y-6">
        <form onSubmit={handleSearch} className="p-4 sm:p-6 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-400" /> Natural Language Meaning Query
          </h3>

          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="w-full p-3 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white focus:border-indigo-500 outline-none resize-none"
            placeholder="Ask or describe what to retrieve from your organization's indexed documents..."
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-slate-300 font-medium">Minimum Relevance Threshold</span>
                <span className="text-emerald-400 font-mono font-bold">{(similarityThreshold * 100).toFixed(0)}%</span>
              </div>
              <input
                type="range"
                min="0.05"
                max="0.90"
                step="0.05"
                value={similarityThreshold}
                onChange={(e) => setSimilarityThreshold(parseFloat(e.target.value))}
                className="w-full accent-indigo-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(['hybrid', 'semantic', 'keyword'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize border ${mode === m ? 'border-indigo-500 bg-indigo-600/20 text-indigo-300' : 'border-slate-700 text-slate-400'}`}
                >
                  {m}
                </button>
              ))}
              <label className="ml-auto flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                <input type="checkbox" checked={rerank} onChange={(e) => setRerank(e.target.checked)} className="accent-indigo-500" />
                Rerank
              </label>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={searching || prompt.trim().length < 2}
            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-all shadow flex items-center gap-2"
          >
            <Search className="w-3.5 h-3.5" /> {searching ? 'Querying Vector Index...' : 'Run Knowledge Search'}
          </button>
        </form>

        <div className="space-y-3">
          {searched && results.length === 0 && !error && (
            <div className="p-6 rounded-2xl border border-slate-800 bg-slate-900/40 text-center text-xs text-slate-400">
              No matching document chunks met the minimum threshold. Try lowering the threshold or uploading documents in the Document Library.
            </div>
          )}
          {results.map((r) => (
            <div key={r.chunkId} className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-white break-words">
                  {r.title} (Chunk #{r.chunkIndex})
                </span>
                <span className="text-emerald-400 font-mono font-semibold">
                  {(r.score * 100).toFixed(1)}% Relevance
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed bg-slate-950 p-3 rounded-xl border border-slate-800 break-words">
                {r.text}
              </p>
              <div className="text-[11px] text-slate-400 flex flex-wrap gap-3">
                <span>Semantic: {(r.semanticScore * 100).toFixed(1)}%</span>
                <span>Lexical/BM25: {(r.lexicalScore * 100).toFixed(1)}%</span>
                {r.rerankScore !== undefined && <span>Rerank: {(r.rerankScore * 100).toFixed(1)}%</span>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </ModuleLayout>
  );
}
