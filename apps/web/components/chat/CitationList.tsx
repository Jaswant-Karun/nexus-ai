"use client";

import React from "react";
import { BookOpen, Brain, Database, FileText } from "lucide-react";

export interface CitationItem {
  id: string;
  sourceType: "attachment" | "knowledge" | "memory" | "vector";
  title: string;
  snippet: string;
  score?: number;
  url?: string;
}

const BADGE_CONFIG: Record<
  CitationItem["sourceType"],
  { label: string; color: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  attachment: { label: "Attachment", color: "text-cyan-300 border-cyan-500/30 bg-cyan-500/10", Icon: FileText },
  knowledge: { label: "Knowledge", color: "text-emerald-300 border-emerald-500/30 bg-emerald-500/10", Icon: BookOpen },
  vector: { label: "Vector Match", color: "text-indigo-300 border-indigo-500/30 bg-indigo-500/10", Icon: Database },
  memory: { label: "Memory", color: "text-amber-300 border-amber-500/30 bg-amber-500/10", Icon: Brain },
};

export function CitationList({ citations }: { citations: CitationItem[] }) {
  if (!citations.length) return null;

  return (
    <details className="mt-2 w-full rounded-xl border border-white/[0.08] bg-dark-950/70 px-3 py-2 text-xs">
      <summary className="cursor-pointer select-none font-medium text-slate-300 hover:text-white">
        Sources &amp; Context Cited ({citations.length})
      </summary>
      <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
        {citations.map((cite) => {
          const cfg = BADGE_CONFIG[cite.sourceType] ?? BADGE_CONFIG.knowledge;
          const Icon = cfg.Icon;
          return (
            <div
              key={`${cite.sourceType}:${cite.id}`}
              className="min-w-0 rounded-lg border border-white/[0.06] bg-white/[0.02] p-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${cfg.color}`}>
                  <Icon className="h-3 w-3" />
                  {cfg.label}
                </span>
                {typeof cite.score === "number" && (
                  <span className="text-[10px] text-slate-500">score {cite.score}</span>
                )}
              </div>
              <p className="mt-1.5 truncate text-[11px] font-semibold text-white">{cite.title}</p>
              <p className="mt-0.5 line-clamp-3 break-words text-[11px] leading-relaxed text-slate-400">
                {cite.snippet}
              </p>
            </div>
          );
        })}
      </div>
    </details>
  );
}
