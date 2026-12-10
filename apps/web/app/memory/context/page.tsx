'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { memorySubnav } from '@/app/memory/page';
import { memoryService, type MemoryRecord } from '@/services/memory.service';
import { Cpu, FolderKanban, Loader2, Trash2 } from 'lucide-react';

interface ProjectOption {
  id: string;
  name: string;
}

export default function ProjectAndAgentContextPage() {
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [projectMemories, setProjectMemories] = useState<MemoryRecord[]>([]);
  const [agentMemories, setAgentMemories] = useState<MemoryRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [projRes, agentRes, pMemRes] = await Promise.all([
        fetch('/api/projects', { credentials: 'include' }).then((r) => r.json()).catch(() => null),
        memoryService.list({ scope: 'agent' }),
        memoryService.list({ scope: 'project', projectId: selectedProjectId || undefined }),
      ]);
      if (projRes?.success && Array.isArray(projRes.data)) {
        setProjects(projRes.data.map((p: { id: string; name: string }) => ({ id: p.id, name: p.name })));
      }
      setAgentMemories(agentRes.data ?? []);
      setProjectMemories(pMemRes.data ?? []);
    } finally {
      setLoading(false);
    }
  }, [selectedProjectId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ModuleLayout
      title="Project Memory & Agent Execution Context"
      subtitle="Role-isolated project memory and persistent multi-agent orchestration insights"
      subnav={memorySubnav}
    >
      <div className="space-y-6">
        <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <FolderKanban className="w-4 h-4 text-emerald-400" />
            <span>Filter by Project Workspace:</span>
          </div>
          <select
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="w-full sm:w-72 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"
          >
            <option value="">All My Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading project & agent context...
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <FolderKanban className="w-4 h-4 text-emerald-400" /> Project Memory ({projectMemories.length})
              </h2>
              {projectMemories.length === 0 ? (
                <div className="p-6 text-center rounded-2xl bg-slate-900/40 border border-slate-800 text-xs text-slate-500">
                  No project-scoped memories yet.
                </div>
              ) : (
                projectMemories.map((m) => (
                  <div key={m.id} className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 flex justify-between gap-3">
                    <div className="space-y-1">
                      {m.project && (
                        <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          {m.project.name}
                        </span>
                      )}
                      <p className="text-xs sm:text-sm text-slate-200">{m.content}</p>
                    </div>
                    <button
                      onClick={async () => {
                        await memoryService.remove(m.id);
                        await load();
                      }}
                      className="self-start p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Cpu className="w-4 h-4 text-indigo-400" /> Agent Execution Context ({agentMemories.length})
              </h2>
              {agentMemories.length === 0 ? (
                <div className="p-6 text-center rounded-2xl bg-slate-900/40 border border-slate-800 text-xs text-slate-500">
                  No agent execution memories recorded yet.
                </div>
              ) : (
                agentMemories.map((m) => (
                  <div key={m.id} className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 flex justify-between gap-3">
                    <div className="space-y-1">
                      <span className="text-[10px] px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                        Importance {m.importance}/10
                      </span>
                      <p className="text-xs sm:text-sm text-slate-200">{m.content}</p>
                    </div>
                    <button
                      onClick={async () => {
                        await memoryService.remove(m.id);
                        await load();
                      }}
                      className="self-start p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
