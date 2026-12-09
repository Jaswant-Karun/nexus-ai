"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { ArrowLeft, Code2, Download, FileText } from "lucide-react";

const chatSubnav = [
  { label: "Active Chat", href: "/chat" },
  { label: "New Conversation", href: "/chat/new" },
  { label: "History", href: "/chat/history" },
  { label: "Share", href: "/chat/share" },
  { label: "Export", href: "/chat/export" },
];

type ConversationOption = {
  id: string;
  title: string;
  _count: { messages: number };
};

export default function ChatExportPage() {
  const [conversations, setConversations] = useState<ConversationOption[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/conversations?archived=all&limit=100", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : Promise.reject(res.status)))
      .then((payload: { data?: ConversationOption[] }) => {
        const list = payload.data ?? [];
        setConversations(list);
        if (list.length > 0) setSelectedId(list[0].id);
      })
      .catch(() => setError("Unable to load conversations. Sign in to export your threads."))
      .finally(() => setLoading(false));
  }, []);

  const handleExport = async (format: "md" | "json") => {
    if (!selectedId) return;
    setDownloading(format);
    setError(null);
    try {
      const res = await fetch(`/api/conversations/${selectedId}/export?format=${format}`, {
        credentials: "include",
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(json?.error ?? `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `nexus-conversation-${selectedId}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed");
    } finally {
      setDownloading(null);
    }
  };

  return (
    <ModuleLayout
      title="Export Conversation Data"
      subtitle="Download verified transcripts, code blocks, citations, and token metadata"
      subnav={chatSubnav}
      actions={
        <Link
          href="/chat"
          className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-slate-300 transition-all hover:bg-slate-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Chat
        </Link>
      }
    >
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="space-y-6 rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
          <div>
            <h3 className="mb-1 text-base font-bold text-white">Select Conversation</h3>
            <p className="text-xs text-slate-400">
              Choose one of your saved threads to export in Markdown or structured JSON format.
            </p>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Conversation Thread
            </label>
            {loading ? (
              <div className="h-10 animate-pulse rounded-xl bg-slate-800" />
            ) : conversations.length === 0 ? (
              <p className="text-xs text-slate-400">
                No conversations available yet. Start a conversation first.
              </p>
            ) : (
              <select
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                {conversations.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} ({c._count.messages} messages)
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-950 p-5">
              <div>
                <div className="mb-2 flex items-center gap-2">
                  <FileText className="h-5 w-5 text-indigo-400" />
                  <span className="text-sm font-bold text-white">Markdown (.md)</span>
                </div>
                <p className="mb-4 text-xs leading-relaxed text-slate-400">
                  GitHub Flavored Markdown with preserved code blocks, attachments, and citations.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleExport("md")}
                disabled={!selectedId || downloading !== null}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2 text-xs font-semibold text-white shadow transition-all hover:bg-indigo-500 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />{" "}
                {downloading === "md" ? "Exporting…" : "Export Markdown"}
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-950 p-5">
              <div>
                <div className="mb-2 flex items-center gap-2">
                  <Code2 className="h-5 w-5 text-emerald-400" />
                  <span className="text-sm font-bold text-white">JSON Format (.json)</span>
                </div>
                <p className="mb-4 text-xs leading-relaxed text-slate-400">
                  Full structured schema with message IDs, model metadata, tokens, and citations.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleExport("json")}
                disabled={!selectedId || downloading !== null}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-800 py-2 text-xs font-semibold text-slate-200 transition-all hover:bg-slate-700 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />{" "}
                {downloading === "json" ? "Exporting…" : "Export JSON"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </ModuleLayout>
  );
}
