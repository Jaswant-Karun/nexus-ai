'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { kgSubnav } from '@/app/knowledge-graph/page';
import {
  knowledgeGraphService,
  type KnowledgeEntityRecord,
} from '@/services/knowledge-graph.service';
import { Loader2, Plus, Search, Trash2, GitBranch } from 'lucide-react';

export default function KnowledgeEntitiesPage() {
  const [entities, setEntities] = useState<KnowledgeEntityRecord[]>([]);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [label, setLabel] = useState('');
  const [category, setCategory] = useState('technology');
  const [source, setSource] = useState('manual');
  const [attrKey, setAttrKey] = useState('');
  const [attrVal, setAttrVal] = useState('');
  const [confidence, setConfidence] = useState(0.9);
  const [saving, setSaving] = useState(false);

  const [selectedNeighbors, setSelectedNeighbors] = useState<{
    rootLabel: string;
    neighbors: Array<{
      direction: string;
      predicate: string;
      entity: KnowledgeEntityRecord;
    }>;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await knowledgeGraphService.listEntities({
        q: query.trim() || undefined,
        category: categoryFilter || undefined,
      });
      setEntities(res.data ?? []);
    } finally {
      setLoading(false);
    }
  }, [query, categoryFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    setSaving(true);
    setFeedback(null);
    try {
      const attributes = attrKey.trim() ? { [attrKey.trim()]: attrVal.trim() } : {};
      const res = await knowledgeGraphService.createEntity({
        label: label.trim(),
        category: category.trim(),
        source: source.trim() || 'manual',
        confidence,
        attributes,
      });
      if (res.success) {
        setFeedback(res.deduplicated ? 'Merged into existing matching entity.' : 'Created new entity.');
        setLabel('');
        setAttrKey('');
        setAttrVal('');
        await load();
      } else {
        setFeedback(res.error || 'Failed to save entity.');
      }
    } finally {
      setSaving(false);
    }
  };

  const inspectNeighbors = async (entity: KnowledgeEntityRecord) => {
    const res = await knowledgeGraphService.getNeighbors(entity.id, 1);
    if (res.success && res.data) {
      setSelectedNeighbors({
        rootLabel: entity.label,
        neighbors: res.data.neighbors,
      });
    }
  };

  return (
    <ModuleLayout
      title="Knowledge Entities & Attributes"
      subtitle="Create, deduplicate, annotate with provenance, and inspect entity connections"
      subnav={kgSubnav}
    >
      <div className="space-y-6">
        {feedback && (
          <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-xs text-indigo-200">
            {feedback}
          </div>
        )}

        <form onSubmit={handleCreate} className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-indigo-400" /> Add Entity with Provenance & Attributes
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Entity label (e.g. PostgreSQL 16)"
              className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
            />
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Category (e.g. database, system)"
              className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
            />
            <input
              type="text"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="Source provenance (e.g. architecture-doc.pdf)"
              className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
            />
            <input
              type="text"
              value={attrKey}
              onChange={(e) => setAttrKey(e.target.value)}
              placeholder="Attribute key (optional)"
              className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
            />
            <input
              type="text"
              value={attrVal}
              onChange={(e) => setAttrVal(e.target.value)}
              placeholder="Attribute value (optional)"
              className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
            />
            <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300">
              <span>Confidence:</span>
              <input
                type="number"
                min={0.1}
                max={1}
                step={0.05}
                value={confidence}
                onChange={(e) => setConfidence(Number(e.target.value))}
                className="w-16 bg-transparent text-indigo-300 font-mono"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={saving || !label.trim()}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold text-white"
          >
            {saving ? 'Saving...' : 'Save Entity'}
          </button>
        </form>

        {/* Filter */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter entities by label, category, or source..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white"
            />
          </div>
          <input
            type="text"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            placeholder="Category filter (optional)"
            className="sm:w-52 px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white"
          />
        </div>

        {selectedNeighbors && (
          <div className="p-4 rounded-2xl bg-cyan-500/5 border border-cyan-500/30 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-cyan-300">
                1-Hop Neighbors of {selectedNeighbors.rootLabel} ({selectedNeighbors.neighbors.length})
              </h3>
              <button onClick={() => setSelectedNeighbors(null)} className="text-xs text-slate-400 underline">
                Close
              </button>
            </div>
            {selectedNeighbors.neighbors.length === 0 ? (
              <p className="text-xs text-slate-500">No linked entities yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {selectedNeighbors.neighbors.map((n, idx) => (
                  <span key={idx} className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200">
                    {n.direction === 'outgoing' ? '→' : '←'} <em>{n.predicate}</em> {n.entity.label}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading entities...
          </div>
        ) : entities.length === 0 ? (
          <div className="p-8 text-center rounded-2xl bg-slate-900/40 border border-slate-800 text-xs text-slate-500">
            No entities found. Create your first node above.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {entities.map((e) => (
              <div key={e.id} className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-white">{e.label}</h3>
                    <div className="flex flex-wrap gap-1.5 mt-1 text-[10px]">
                      <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 uppercase">
                        {e.category}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                        src: {e.source}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                        {(e.confidence * 100).toFixed(0)}% conf
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => void inspectNeighbors(e)}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-cyan-500/20 text-cyan-300"
                      title="Inspect neighbors"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={async () => {
                        await knowledgeGraphService.deleteEntity(e.id);
                        await load();
                      }}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                      title="Delete entity"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {e.attributes && Object.keys(e.attributes).length > 0 && (
                  <pre className="p-2 rounded-lg bg-slate-950 text-[11px] text-slate-400 overflow-x-auto">
                    {JSON.stringify(e.attributes)}
                  </pre>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
