'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { kgSubnav } from '@/app/knowledge-graph/page';
import {
  knowledgeGraphService,
  type KnowledgeEntityRecord,
  type KnowledgeRelationshipRecord,
} from '@/services/knowledge-graph.service';
import { ChevronDown, ChevronRight, Loader2, Network, RefreshCw } from 'lucide-react';

export default function KnowledgeGraphVisualizationPage() {
  const [entities, setEntities] = useState<KnowledgeEntityRecord[]>([]);
  const [rels, setRels] = useState<KnowledgeRelationshipRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expandedMobile, setExpandedMobile] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [entRes, relRes] = await Promise.all([
        knowledgeGraphService.listEntities({ limit: 40 }),
        knowledgeGraphService.listRelationships({ limit: 80 }),
      ]);
      const list = entRes.data ?? [];
      setEntities(list);
      setRels(relRes.data ?? []);
      if (list.length > 0 && !selectedId) setSelectedId(list[0].id);
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    void load();
  }, [load]);

  const positions = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    const cx = 340;
    const cy = 220;
    const n = entities.length;
    entities.forEach((e, idx) => {
      if (n === 1) {
        map.set(e.id, { x: cx, y: cy });
      } else {
        const angle = (idx / n) * Math.PI * 2 - Math.PI / 2;
        const radius = idx % 2 === 0 ? 155 : 105;
        map.set(e.id, {
          x: Math.round(cx + Math.cos(angle) * radius),
          y: Math.round(cy + Math.sin(angle) * radius),
        });
      }
    });
    return map;
  }, [entities]);

  const selectedEntity = entities.find((e) => e.id === selectedId) ?? null;
  const selectedEdges = rels.filter((r) => r.subjectId === selectedId || r.objectId === selectedId);

  return (
    <ModuleLayout
      title="Interactive Knowledge Graph Visualizer"
      subtitle="Live database node-link diagram on desktop and expandable hierarchy tree on mobile"
      subnav={kgSubnav}
      actions={
        <button
          onClick={() => void load()}
          className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      }
    >
      {loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin" /> Rendering graph...
        </div>
      ) : entities.length === 0 ? (
        <div className="p-10 text-center rounded-2xl bg-slate-900/40 border border-slate-800 space-y-2">
          <Network className="w-8 h-8 text-slate-600 mx-auto" />
          <p className="text-sm text-slate-300">No graph nodes available to visualize yet.</p>
          <p className="text-xs text-slate-500">Add entities and relationships to explore the live graph.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Desktop Interactive SVG Graph */}
          <div className="hidden md:block lg:col-span-2 p-4 rounded-2xl bg-slate-950 border border-slate-800 overflow-hidden">
            <svg viewBox="0 0 680 440" className="w-full h-[420px]">
              {rels.map((r) => {
                const from = positions.get(r.subjectId);
                const to = positions.get(r.objectId);
                if (!from || !to) return null;
                const active = r.subjectId === selectedId || r.objectId === selectedId;
                return (
                  <g key={r.id}>
                    <line
                      x1={from.x}
                      y1={from.y}
                      x2={to.x}
                      y2={to.y}
                      stroke={active ? '#6366f1' : '#334155'}
                      strokeWidth={active ? 2 : 1}
                    />
                    <text
                      x={(from.x + to.x) / 2}
                      y={(from.y + to.y) / 2 - 4}
                      fill={active ? '#a5b4fc' : '#64748b'}
                      fontSize="9"
                      textAnchor="middle"
                    >
                      {r.predicate}
                    </text>
                  </g>
                );
              })}

              {entities.map((e) => {
                const pos = positions.get(e.id);
                if (!pos) return null;
                const isSelected = e.id === selectedId;
                return (
                  <g
                    key={e.id}
                    className="cursor-pointer"
                    onClick={() => setSelectedId(e.id)}
                  >
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r={isSelected ? 22 : 16}
                      fill={isSelected ? '#4f46e5' : '#0f172a'}
                      stroke={isSelected ? '#818cf8' : '#38bdf8'}
                      strokeWidth={isSelected ? 3 : 1.5}
                    />
                    <text
                      x={pos.x}
                      y={pos.y + 32}
                      fill="#e2e8f0"
                      fontSize="11"
                      fontWeight={isSelected ? '700' : '500'}
                      textAnchor="middle"
                    >
                      {e.label.slice(0, 20)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Mobile Expandable Hierarchy List */}
          <div className="md:hidden space-y-2.5">
            {entities.map((e) => {
              const related = rels.filter((r) => r.subjectId === e.id || r.objectId === e.id);
              const open = Boolean(expandedMobile[e.id]);
              return (
                <div key={e.id} className="rounded-2xl bg-slate-900/60 border border-slate-800 overflow-hidden">
                  <button
                    onClick={() => {
                      setSelectedId(e.id);
                      setExpandedMobile((prev) => ({ ...prev, [e.id]: !open }));
                    }}
                    className="w-full p-3.5 flex items-center justify-between text-left"
                  >
                    <div>
                      <div className="text-xs font-semibold text-white">{e.label}</div>
                      <div className="text-[11px] text-slate-400">
                        {e.category} • {related.length} connections
                      </div>
                    </div>
                    {open ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
                  </button>
                  {open && (
                    <div className="px-3.5 pb-3.5 space-y-1.5 border-t border-slate-800 pt-2">
                      {related.length === 0 ? (
                        <p className="text-[11px] text-slate-500">Isolated node (no links).</p>
                      ) : (
                        related.map((r) => (
                          <div key={r.id} className="text-xs text-slate-300 flex flex-wrap gap-1">
                            <span>{r.subjectId === e.id ? '→' : '←'}</span>
                            <span className="text-indigo-300 font-mono">{r.predicate}</span>
                            <span className="font-semibold text-cyan-300">
                              {r.subjectId === e.id ? r.object.label : r.subject.label}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Selected Node Inspector */}
          <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
            <h2 className="text-sm font-semibold text-white">Entity Inspector</h2>
            {selectedEntity ? (
              <div className="space-y-3 text-xs">
                <div>
                  <div className="text-base font-bold text-white">{selectedEntity.label}</div>
                  <div className="text-slate-400 mt-0.5">
                    Category: <span className="text-indigo-300">{selectedEntity.category}</span>
                  </div>
                  <div className="text-slate-400">
                    Provenance: <span className="text-slate-200">{selectedEntity.source}</span> ({(selectedEntity.confidence * 100).toFixed(0)}%)
                  </div>
                </div>

                {selectedEntity.attributes && Object.keys(selectedEntity.attributes).length > 0 && (
                  <pre className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-[11px] text-slate-300 overflow-x-auto">
                    {JSON.stringify(selectedEntity.attributes, null, 2)}
                  </pre>
                )}

                <div className="space-y-1.5 pt-2 border-t border-slate-800">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Connected Triples ({selectedEdges.length})
                  </div>
                  {selectedEdges.length === 0 ? (
                    <p className="text-slate-500">No linked triples.</p>
                  ) : (
                    selectedEdges.map((r) => (
                      <div key={r.id} className="p-2 rounded-lg bg-slate-950 text-[11px] text-slate-300">
                        {r.subject.label} <span className="text-indigo-400 font-mono">{r.predicate}</span> {r.object.label}
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">Select a node to view attributes and edges.</p>
            )}
          </div>
        </div>
      )}
    </ModuleLayout>
  );
}
