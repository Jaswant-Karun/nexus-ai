'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { kgSubnav } from '@/app/knowledge-graph/page';
import {
  knowledgeGraphService,
  type KnowledgeEntityRecord,
  type KnowledgeRelationshipRecord,
} from '@/services/knowledge-graph.service';
import { Loader2, Plus, Search, Trash2 } from 'lucide-react';

export default function KnowledgeRelationshipsPage() {
  const [entities, setEntities] = useState<KnowledgeEntityRecord[]>([]);
  const [rels, setRels] = useState<KnowledgeRelationshipRecord[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [subjectId, setSubjectId] = useState('');
  const [predicate, setPredicate] = useState('depends_on');
  const [objectId, setObjectId] = useState('');
  const [source, setSource] = useState('manual');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [entRes, relRes] = await Promise.all([
        knowledgeGraphService.listEntities(),
        knowledgeGraphService.listRelationships({ q: query.trim() || undefined }),
      ]);
      const entList = entRes.data ?? [];
      setEntities(entList);
      setRels(relRes.data ?? []);
      if (!subjectId && entList.length >= 1) setSubjectId(entList[0].id);
      if (!objectId && entList.length >= 2) setObjectId(entList[1].id);
    } finally {
      setLoading(false);
    }
  }, [query, subjectId, objectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjectId || !predicate.trim() || !objectId) return;
    setSaving(true);
    setError(null);
    try {
      const res = await knowledgeGraphService.createRelationship({
        subjectId,
        predicate: predicate.trim(),
        objectId,
        source: source.trim() || 'manual',
      });
      if (!res.success) {
        setError(res.error || 'Failed to create relationship.');
      } else {
        await load();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModuleLayout
      title="Semantic Relationships & Triples"
      subtitle="Connect graph entities with directed predicates, provenance sources, and confidence scores"
      subnav={kgSubnav}
    >
      <div className="space-y-6">
        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleCreate} className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-cyan-400" /> Create Relationship Triple
          </h2>
          {entities.length < 2 ? (
            <p className="text-xs text-amber-300">Create at least two entities first to connect them.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <select
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-100"
              >
                {entities.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.label} ({e.category})
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={predicate}
                onChange={(e) => setPredicate(e.target.value)}
                placeholder="predicate (e.g. powers)"
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-indigo-300 font-mono"
              />
              <select
                value={objectId}
                onChange={(e) => setObjectId(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-100"
              >
                {entities.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.label} ({e.category})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-xs font-semibold text-white"
              >
                {saving ? 'Linking...' : 'Link Entities'}
              </button>
            </div>
          )}
        </form>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search triples by subject, predicate, or object..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white"
          />
        </div>

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading relationships...
          </div>
        ) : rels.length === 0 ? (
          <div className="p-8 text-center rounded-2xl bg-slate-900/40 border border-slate-800 text-xs text-slate-500">
            No relationships found.
          </div>
        ) : (
          <div className="space-y-3">
            {rels.map((r) => (
              <div
                key={r.id}
                className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                  <span className="font-semibold text-white">{r.subject.label}</span>
                  <span className="px-2.5 py-0.5 rounded-lg bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 font-mono text-[11px]">
                    — {r.predicate} →
                  </span>
                  <span className="font-semibold text-cyan-300">{r.object.label}</span>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-slate-400 shrink-0">
                  <span>src: {r.source}</span>
                  <span>{(r.confidence * 100).toFixed(0)}%</span>
                  <button
                    onClick={async () => {
                      await knowledgeGraphService.deleteRelationship(r.id);
                      await load();
                    }}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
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
