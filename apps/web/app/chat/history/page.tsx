"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import ModuleLayout from "@/components/layout/ModuleLayout";
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  Clock,
  Pencil,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";

const chatSubnav = [
  { label: "Active Chat", href: "/chat" },
  { label: "New Conversation", href: "/chat/new" },
  { label: "History", href: "/chat/history" },
  { label: "Share", href: "/chat/share" },
  { label: "Export", href: "/chat/export" },
];

type Conversation = {
  id: string;
  title: string;
  model?: string | null;
  archived: boolean;
  lastMessageAt: string;
  messages: Array<{ content: string }>;
  _count: { messages: number };
};

export default function ChatHistoryPage() {
  const [threads, setThreads] = useState<Conversation[]>([]);
  const [search, setSearch] = useState("");
  const [archivedFilter, setArchivedFilter] = useState<"false" | "true" | "all">("all");
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");

  const loadThreads = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ archived: archivedFilter, limit: "100" });
      if (search.trim()) params.set("search", search.trim());
      const res = await fetch(`/api/conversations?${params.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setThreads([]);
        return;
      }
      const payload = (await res.json()) as { data?: Conversation[] };
      setThreads(payload.data ?? []);
    } catch {
      setThreads([]);
    } finally {
      setLoading(false);
    }
  }, [archivedFilter, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadThreads();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadThreads]);

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/conversations/${id}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (res.ok) {
      setThreads((prev) => prev.filter((t) => t.id !== id));
    }
  };

  const handleToggleArchive = async (id: string, archived: boolean) => {
    const res = await fetch(`/api/conversations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ archived }),
    });
    if (res.ok) void loadThreads();
  };

  const handleSaveRename = async (id: string) => {
    const title = draftTitle.trim();
    if (!title) {
      setEditingId(null);
      return;
    }
    const res = await fetch(`/api/conversations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ title }),
    });
    setEditingId(null);
    if (res.ok) void loadThreads();
  };

  return (
    <ModuleLayout
      title="Conversation Archives"
      subtitle="Search, rename, archive, and resume your persistent multi-model sessions"
      subnav={chatSubnav}
      actions={
        <Link
          href="/chat/new"
          className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-md shadow-indigo-600/30 transition-all hover:bg-indigo-500"
        >
          <Sparkles className="h-3.5 w-3.5" /> Start New Session
        </Link>
      }
    >
      <div className="space-y-6">
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full max-w-md">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              placeholder="Search titles or message contents…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-950 py-2 pl-9 pr-4 text-xs text-slate-200 placeholder-slate-500 focus:border-indigo-500 focus:outline-none sm:text-sm"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(["all", "false", "true"] as const).map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => setArchivedFilter(val)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  archivedFilter === val
                    ? "border-indigo-500/40 bg-indigo-500/15 text-indigo-300"
                    : "border-slate-800 bg-slate-950 text-slate-400 hover:text-white"
                }`}
              >
                {val === "all" ? "All" : val === "false" ? "Active" : "Archived"}
              </button>
            ))}
            <span className="ml-1 text-xs text-slate-400">
              {threads.length} {threads.length === 1 ? "Thread" : "Threads"}
            </span>
          </div>
        </div>

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-24 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/50" />
            ))}
          </div>
        ) : threads.length === 0 ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
            No conversations found matching your filter.
          </div>
        ) : (
          <div className="space-y-3">
            {threads.map((thread) => (
              <div
                key={thread.id}
                className="group flex flex-col justify-between gap-4 rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4 transition-all hover:border-slate-700 sm:flex-row sm:items-center sm:p-5"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  {editingId === thread.id ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void handleSaveRename(thread.id);
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        autoFocus
                        className="w-full max-w-sm rounded-lg border border-indigo-500 bg-slate-950 px-2.5 py-1 text-sm text-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveRename(thread.id)}
                        className="rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-base font-bold text-white group-hover:text-indigo-300 transition-colors">
                        {thread.title}
                      </h3>
                      <span className="rounded border border-indigo-500/20 bg-indigo-500/10 px-2 py-0.5 font-mono text-[10px] text-indigo-400">
                        {thread.model || "auto"}
                      </span>
                      {thread.archived && (
                        <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300">
                          Archived
                        </span>
                      )}
                    </div>
                  )}

                  <p className="max-w-2xl truncate text-xs text-slate-400">
                    {thread.messages[0]?.content ?? "No messages yet"}
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" /> {new Date(thread.lastMessageAt).toLocaleString()}
                    </span>
                    <span>•</span>
                    <span>{thread._count.messages} messages</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 self-end sm:self-center">
                  <Link
                    href={`/chat?conversation=${thread.id}`}
                    className="flex items-center gap-1 rounded-xl bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-slate-200 shadow transition-all hover:bg-indigo-600 hover:text-white"
                  >
                    Resume <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(thread.id);
                      setDraftTitle(thread.title);
                    }}
                    title="Rename conversation"
                    className="rounded-xl border border-slate-800 bg-slate-950 p-2 text-slate-400 hover:text-white"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleArchive(thread.id, !thread.archived)}
                    title={thread.archived ? "Restore" : "Archive"}
                    className="rounded-xl border border-slate-800 bg-slate-950 p-2 text-slate-400 hover:text-cyan-300"
                  >
                    {thread.archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(thread.id)}
                    title="Delete conversation"
                    className="rounded-xl border border-slate-800 bg-slate-950 p-2 text-slate-400 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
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
