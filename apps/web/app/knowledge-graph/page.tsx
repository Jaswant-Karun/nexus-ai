'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  knowledgeGraphService,
  type KnowledgeEntityRecord,
  type KnowledgeGraphStats,
  type KnowledgeRelationshipRecord,
} from '@/services/knowledge-graph.service';
import { GitFork, Loader2, Network, Plus, RefreshCw, Search, Share2 } from 'lucide-react';

export const kgSubnav = [
  { label: 'Overview', href: '/knowledge-graph' },
  { label: 'Graph Visualizer', href: '/knowledge-graph/visualization' },
  { label: 'Entities & Nodes', href: '/knowledge-graph/nodes' },
  { label: 'Relationships', href: '/knowledge-graph/relationships' },
  { label: 'Search & Traverse', href: '/knowledge-graph/search' },
];

export default function KnowledgeGraphHubPage() {
  const [stats, setStats] = useState<KnowledgeGraphStats | null>(null);
  const [entities, setEntities] = useState<KnowledgeEntityRecord[]>([]);
  const [rels, setRels] = useState<KnowledgeRelationshipRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [label, setLabel] = useState('');
  const [category, setCategory] = useState('concept');
  const [source, setSource] = useState('user');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsRes, entRes, relRes] = await Promise.all([
        knowledgeGraphService.getStats(),
        knowledgeGraphService.listEntities(),
        knowledgeGraphService.listRelationships(),
      ]);
      if (!statsRes.success) {
        setError(statsRes.error || 'Failed to load graph stats.');
      } else {
        setStats(statsRes.data ?? null);
      }
      setEntities(entRes.data ?? []);
      setRels(relRes.data ?? []);
    } catch {
      setError('Unable to reach knowledge graph API.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await knowledgeGraphService.createEntity({
        label: label.trim(),
        category: category.trim() || 'concept',
        source: source.trim() || 'user',
      });
      if (!res.success) {
        setError(res.error || 'Failed to create entity.');
      } else {
        setLabel('');
        await load();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModuleLayout
      title="Persistent Knowledge Graph"
      subtitle="PostgreSQL-backed semantic entities, typed relationships, provenance metadata, and neighbor traversal"
      subnav={kgSubnav}
      actions={
        <div className="flex items-center gap-2">
          <button
            onClick={() => void load()}
            className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-xs text-slate-200 flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <Link
            href="/knowledge-graph/visualization"
            className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
          >
            Visualizer
          </Link>
        </div>
      }
    >
      <div className="space-y-6">
        {error && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center justify-between gap-2">
            <span>{error}</span>
            <button onClick={() => void load()} className="underline font-semibold">
              Retry
            </button>
          </div>
        )}

        {/* Real DB Statistics (zero hardcoded numbers) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            <span className="text-[11px] uppercase tracking-wider text-slate-400">Entities</span>
            <div className="text-2xl font-bold text-white mt-1">
              {loading ? '—' : stats?.totalEntities ?? 0}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">Deduplicated per org</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            <span className="text-[11px] uppercase tracking-wider text-slate-400">Relationships</span>
            <div className="text-2xl font-bold text-indigo-400 mt-1">
              {loading ? '—' : stats?.totalRelationships ?? 0}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">Verified directed triples</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            <span className="text-[11px] uppercase tracking-wider text-slate-400">Entity Types</span>
            <div className="text-2xl font-bold text-cyan-400 mt-1">
              {loading ? '—' : stats?.categoriesCount ?? 0}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">Distinct ontology labels</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            <span className="text-[11px] uppercase tracking-wider text-slate-400">Provenance Sources</span>
            <div className="text-2xl font-bold text-emerald-400 mt-1">
              {loading ? '—' : stats?.sourcesCount ?? 0}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">Documents & user citations</p>
          </div>
        </div>

        {/* Quick Entity Create */}
        <form onSubmit={handleQuickCreate} className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-indigo-400" /> Add or Merge Graph Entity
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Entity name (e.g. FastAPI Gateway)"
              className="sm:col-span-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs sm:text-sm text-white"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"
            >
              <option value="concept">concept</option>
              <option value="system">system</option>
              <option value="technology">technology</option>
              <option value="person">person</option>
              <option value="organization">organization</option>
              <option value="document">document</option>
              <option value="requirement">requirement</option>
            </select>
            <input
              type="text"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="Provenance source"
              className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"
            />
          </div>
          <button
            type="submit"
            disabled={saving || !label.trim()}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold text-white"
          >
            {saving ? 'Saving...' : 'Create Entity'}
          </button>
        </form>

        {/* Quick Navigation */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Link href="/knowledge-graph/visualization" className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 hover:border-indigo-500/40 transition-colors">
            <Network className="w-6 h-6 text-indigo-400 mb-2" />
            <h3 className="text-sm font-semibold text-white">Interactive Graph Canvas</h3>
            <p className="text-xs text-slate-400 mt-1">Inspect connected entities on desktop or expandable hierarchy on mobile.</p>
          </Link>
          <Link href="/knowledge-graph/relationships" className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 hover:border-cyan-500/40 transition-colors">
            <Share2 className="w-6 h-6 text-cyan-400 mb-2" />
            <h3 className="text-sm font-semibold text-white">Manage Relationships</h3>
            <p className="text-xs text-slate-400 mt-1">Link entities with typed predicates, confidence scores, and provenance.</p>
          </Link>
          <Link href="/knowledge-graph/search" className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 hover:border-emerald-500/40 transition-colors">
            <Search className="w-6 h-6 text-emerald-400 mb-2" />
            <h3 className="text-sm font-semibold text-white">Search & Neighbor Traversal</h3>
            <p className="text-xs text-slate-400 mt-1">Explore 1–2 hop incoming and outgoing neighborhood paths.</p>
          </Link>
        </div>

        {/* Category Breakdown & Recent Triples */}
        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading graph data...
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
              <h3 className="text-sm font-semibold text-white">Recent Entities ({entities.length})</h3>
              {entities.length === 0 ? (
                <p className="text-xs text-slate-500">No entities persisted in this organization yet.</p>
              ) : (
                <div className="space-y-2">
                  {entities.slice(0, 8).map((e) => (
                    <div key={e.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800/80 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 truncate">{e.label}</div>
                        <div className="text-[11px] text-slate-500">
                          {e.category} • source: {e.source} • conf {(e.confidence * 100).toFixed(0)}%
                        </div>
                      </div>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-slate-900 text-slate-400 shrink-0">
                        {(e._count?.outgoing ?? 0) + (e._count?.incoming ?? 0)} edges
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <GitFork className="w-4 h-4 text-cyan-400" /> Recent Relationships ({rels.length})
              </h3>
              {rels.length === 0 ? (
                <p className="text-xs text-slate-500">No relationships persisted yet. Add entities then connect them.</p>
              ) : (
                <div className="space-y-2">
                  {rels.slice(0, 8).map((r) => (
                    <div key={r.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800/80 text-xs flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-100">{r.subject.label}</span>
                      <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-mono text-[10px]">
                        {r.predicate}
                      </span>
                      <span className="font-semibold text-cyan-300">{r.object.label}</span>
                      <span className="ml-auto text-[10px] text-slate-500">src: {r.source}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
