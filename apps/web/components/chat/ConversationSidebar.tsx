"use client";

import React, { useState } from "react";
import {
  Archive,
  ArchiveRestore,
  Check,
  MessageSquarePlus,
  Pencil,
  Pin,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

export interface ConversationListItem {
  id: string;
  title: string;
  model?: string | null;
  pinned: boolean;
  archived: boolean;
  lastMessageAt: string;
  _count?: { messages: number };
  messages?: Array<{ role: string; content: string; createdAt: string }>;
}

interface ConversationSidebarProps {
  conversations: ConversationListItem[];
  activeId: string | null;
  searchQuery: string;
  archivedView: boolean;
  loading: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSearchChange: (q: string) => void;
  onToggleArchivedView: (archived: boolean) => void;
  onSelect: (id: string) => void;
  onCreateNew: () => void;
  onRename: (id: string, title: string) => Promise<void>;
  onTogglePin: (id: string, pinned: boolean) => Promise<void>;
  onToggleArchive: (id: string, archived: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function ConversationSidebar({
  conversations,
  activeId,
  searchQuery,
  archivedView,
  loading,
  mobileOpen,
  onCloseMobile,
  onSearchChange,
  onToggleArchivedView,
  onSelect,
  onCreateNew,
  onRename,
  onTogglePin,
  onToggleArchive,
  onDelete,
}: ConversationSidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const commitRename = async (id: string) => {
    const trimmed = draftTitle.trim();
    if (!trimmed) {
      setEditingId(null);
      return;
    }
    setBusyId(id);
    try {
      await onRename(id, trimmed);
    } finally {
      setBusyId(null);
      setEditingId(null);
    }
  };

  const innerContent = (
    <div className="flex h-full w-72 flex-col border-r border-white/[0.06] bg-dark-900/95 text-slate-200">
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-3.5 py-3">
        <button
          type="button"
          onClick={() => {
            onCreateNew();
            onCloseMobile();
          }}
          className="flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
        >
          <MessageSquarePlus className="h-3.5 w-3.5" />
          New Chat
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close conversation sidebar"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 text-slate-400 hover:bg-white/5 hover:text-white lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Search + Active/Archived tabs */}
      <div className="space-y-2 border-b border-white/[0.06] p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search conversations…"
            className="w-full rounded-xl border border-white/10 bg-dark-950/80 py-1.5 pl-8 pr-7 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500/50 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-dark-950/60 p-0.5 text-[11px] font-medium">
          <button
            type="button"
            onClick={() => onToggleArchivedView(false)}
            className={cn(
              "rounded-lg py-1.5 transition",
              !archivedView ? "bg-white/10 text-white" : "text-slate-400 hover:text-white",
            )}
          >
            Active
          </button>
          <button
            type="button"
            onClick={() => onToggleArchivedView(true)}
            className={cn(
              "rounded-lg py-1.5 transition",
              archivedView ? "bg-white/10 text-white" : "text-slate-400 hover:text-white",
            )}
          >
            Archived
          </button>
        </div>
      </div>

      {/* Conversation List */}
      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {loading ? (
          <div className="space-y-2 p-2">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-14 animate-pulse rounded-xl bg-white/[0.04]" />
            ))}
          </div>
        ) : conversations.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-slate-500">
            {searchQuery
              ? "No conversations match your search."
              : archivedView
                ? "No archived conversations."
                : "No conversations yet. Start a new chat above."}
          </div>
        ) : (
          conversations.map((conv) => {
            const isActive = conv.id === activeId;
            const isEditing = editingId === conv.id;
            const preview = conv.messages?.[0]?.content?.trim() ?? "";

            return (
              <div
                key={conv.id}
                className={cn(
                  "group rounded-xl border p-2.5 transition",
                  isActive
                    ? "border-indigo-500/40 bg-indigo-500/10"
                    : "border-transparent hover:border-white/10 hover:bg-white/[0.03]",
                )}
              >
                {isEditing ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void commitRename(conv.id);
                        if (e.key === "Escape") setEditingId(null);
                      }}
                      autoFocus
                      className="min-w-0 flex-1 rounded-lg border border-indigo-500/50 bg-dark-950 px-2 py-1 text-xs text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void commitRename(conv.id)}
                      className="rounded-lg p-1 text-emerald-400 hover:bg-white/10"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(conv.id);
                        onCloseMobile();
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-1.5">
                        {conv.pinned && <Pin className="h-3 w-3 shrink-0 text-amber-400" />}
                        <span className="truncate text-xs font-semibold text-white">
                          {conv.title}
                        </span>
                      </div>
                      {preview && (
                        <p className="mt-0.5 truncate text-[11px] text-slate-400">
                          {preview}
                        </p>
                      )}
                      <div className="mt-1 flex items-center gap-1.5 text-[10px] text-slate-500">
                        <span>{conv._count?.messages ?? 0} msgs</span>
                        {conv.model && (
                          <>
                            <span>·</span>
                            <span className="truncate">{conv.model}</span>
                          </>
                        )}
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-0.5 opacity-90 lg:opacity-0 lg:group-hover:opacity-100">
                      <button
                        type="button"
                        disabled={busyId === conv.id}
                        title={conv.pinned ? "Unpin" : "Pin"}
                        onClick={() => {
                          setBusyId(conv.id);
                          void onTogglePin(conv.id, !conv.pinned).finally(() => setBusyId(null));
                        }}
                        className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-amber-300"
                      >
                        <Pin className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={busyId === conv.id}
                        title="Rename"
                        onClick={() => {
                          setEditingId(conv.id);
                          setDraftTitle(conv.title);
                        }}
                        className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={busyId === conv.id}
                        title={conv.archived ? "Restore from archive" : "Archive"}
                        onClick={() => {
                          setBusyId(conv.id);
                          void onToggleArchive(conv.id, !conv.archived).finally(() => setBusyId(null));
                        }}
                        className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-cyan-300"
                      >
                        {conv.archived ? (
                          <ArchiveRestore className="h-3 w-3" />
                        ) : (
                          <Archive className="h-3 w-3" />
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === conv.id}
                        title="Delete conversation"
                        onClick={() => {
                          setBusyId(conv.id);
                          void onDelete(conv.id).finally(() => setBusyId(null));
                        }}
                        className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent panel */}
      <aside className="hidden lg:block shrink-0">{innerContent}</aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full">{innerContent}</div>
        </div>
      )}
    </>
  );
}
