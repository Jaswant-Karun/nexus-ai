'use client';

import React, { useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { kgSubnav } from '@/app/knowledge-graph/page';
import {
  knowledgeGraphService,
  type KnowledgeEntityRecord,
  type KnowledgeRelationshipRecord,
} from '@/services/knowledge-graph.service';
import { GitBranch, Loader2, Search } from 'lucide-react';

export default function KnowledgeGraphSearchPage() {
  const [query, setQuery] = useState('');
  const [depth, setDepth] = useState(2);
  const [entities, setEntities] = useState<KnowledgeEntityRecord[]>([]);
  const [rels, setRels] = useState<KnowledgeRelationshipRecord[]>([]);
  const [traversal, setTraversal] = useState<{
    root: KnowledgeEntityRecord;
    neighbors: Array<{
      hop: number;
      direction: 'outgoing' | 'incoming';
      predicate: string;
      source: string;
      confidence: number;
      entity: KnowledgeEntityRecord;
    }>;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const [entRes, relRes] = await Promise.all([
        knowledgeGraphService.listEntities({ q: query.trim() || undefined }),
        knowledgeGraphService.listRelationships({ q: query.trim() || undefined }),
      ]);
      setEntities(entRes.data ?? []);
      setRels(relRes.data ?? []);
    } finally {
      setLoading(false);
    }
  };

  const handleTraverse = async (entityId: string) => {
    setLoading(true);
    try {
      const res = await knowledgeGraphService.getNeighbors(entityId, depth);
      if (res.success && res.data) {
        setTraversal(res.data);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModuleLayout
      title="Graph Search & Multi-Hop Traversal"
      subtitle="Query real database entities and traverse 1–2 hop neighborhoods"
      subnav={kgSubnav}
    >
      <div className="space-y-6">
        <form onSubmit={handleSearch} className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search entities, categories, predicates, or provenance..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs sm:text-sm text-white"
            />
          </div>
          <select
            value={depth}
            onChange={(e) => setDepth(Number(e.target.value))}
            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"
          >
            <option value={1}>1-Hop Traversal</option>
            <option value={2}>2-Hop Traversal</option>
          </select>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
          >
            {loading ? 'Searching...' : 'Search Graph'}
          </button>
        </form>

        {loading && (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" /> Running graph query...
          </div>
        )}

        {traversal && (
          <div className="p-5 rounded-2xl bg-indigo-500/5 border border-indigo-500/30 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-indigo-400" />
                Neighborhood around &ldquo;{traversal.root.label}&rdquo; ({traversal.neighbors.length} links)
              </h2>
            </div>
            {traversal.neighbors.length === 0 ? (
              <p className="text-xs text-slate-400">This entity has no connected neighbors yet.</p>
            ) : (
              <div className="space-y-2">
                {traversal.neighbors.map((n, idx) => (
                  <div key={idx} className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[10px]">
                        Hop {n.hop} ({n.direction})
                      </span>
                      <span className="text-indigo-300 font-mono">{n.predicate}</span>
                      <span className="font-semibold text-white">{n.entity.label}</span>
                      <span className="text-slate-500">({n.entity.category})</span>
                    </div>
                    <button
                      onClick={() => void handleTraverse(n.entity.id)}
                      className="text-[11px] text-cyan-400 hover:underline"
                    >
                      Pivot here
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-white">Matching Entities ({entities.length})</h3>
            {entities.map((e) => (
              <div key={e.id} className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-white">{e.label}</div>
                  <div className="text-[11px] text-slate-400">{e.category} • src: {e.source}</div>
                </div>
                <button
                  onClick={() => void handleTraverse(e.id)}
                  className="px-3 py-1.5 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-xs text-indigo-300"
                >
                  Traverse
                </button>
              </div>
            ))}
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-white">Matching Relationships ({rels.length})</h3>
            {rels.map((r) => (
              <div key={r.id} className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 text-xs flex flex-wrap items-center gap-2">
                <span className="font-semibold text-white">{r.subject.label}</span>
                <span className="text-indigo-300 font-mono">[{r.predicate}]</span>
                <span className="font-semibold text-cyan-300">{r.object.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </ModuleLayout>
  );
}
