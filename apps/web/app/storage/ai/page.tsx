"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AppNavbar } from "@/components/layout/AppNavbar";
import { StorageLayout } from "@/components/storage/StorageLayout";
import { authFetch } from "@/lib/auth-fetch";
import { formatBytes } from "@/lib/storage";
import { summarizeText, applyReasoning } from "@/lib/ai-client";
import { cn } from "@/lib/utils";
import type { StorageFile } from "@/types/storage";

interface AiDocument extends StorageFile {
  analysisStatus: "pending" | "analyzing" | "completed" | "failed";
}

export default function StorageAiPage() {
  const [docs, setDocs] = useState<AiDocument[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [question, setQuestion] = useState("");
  const [aiAnswer, setAiAnswer] = useState("");
  const [aiAnswering, setAiAnswering] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadFiles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch("/api/storage/files?pageSize=100");
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: StorageFile[];
        error?: string;
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to load storage documents (${res.status})`);
      }
      const mapped: AiDocument[] = (json.data ?? []).map((f) => ({
        ...f,
        analysisStatus: f.aiSummary ? "completed" : "pending",
      }));
      setDocs(mapped);
      setSelectedId((prev) => prev ?? mapped[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load storage documents");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFiles();
  }, [loadFiles]);

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return docs;
    return docs.filter((d) => d.name.toLowerCase().includes(q));
  }, [docs, search]);

  const selectedDoc = useMemo(
    () => docs.find((d) => d.id === selectedId) ?? null,
    [docs, selectedId]
  );

  const handleAnalyze = async (doc: AiDocument) => {
    if (analyzing) return;
    setAnalyzing(true);
    setError(null);
    setDocs((prev) => prev.map((d) => (d.id === doc.id ? { ...d, analysisStatus: "analyzing" } : d)));
    try {
      const text = doc.aiSummary
        ? `Document: ${doc.name}\n\nSummary: ${doc.aiSummary}\n\nKeywords: ${doc.aiKeywords?.join(", ") ?? ""}`
        : `Document: ${doc.name}\nType: ${doc.mimeType}\nSize: ${formatBytes(doc.sizeBytes)}\nTags: ${doc.tags.join(", ") || "none"}`;

      const res = await summarizeText({
        text,
        strategy: "abstractive",
        max_length: 200,
        bullet_points: true,
        model: "gpt-4o",
      });

      setDocs((prev) =>
        prev.map((d) =>
          d.id === doc.id
            ? { ...d, analysisStatus: "completed", aiSummary: res.summary, aiKeywords: res.keywords }
            : d
        )
      );
    } catch (err) {
      setDocs((prev) => prev.map((d) => (d.id === doc.id ? { ...d, analysisStatus: "failed" } : d)));
      setError(err instanceof Error ? err.message : "AI service unavailable for document analysis");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleAskAI = async () => {
    if (!question.trim() || aiAnswering || !selectedDoc) return;
    setAiAnswering(true);
    setAiAnswer("");
    setError(null);
    try {
      const context = selectedDoc.aiSummary
        ? [selectedDoc.aiSummary, ...(selectedDoc.aiKeywords ?? [])]
        : [`Document: ${selectedDoc.name}`];
      const res = await applyReasoning({
        question: question.trim(),
        context,
        strategy: "chain_of_thought",
        model: "gpt-4o",
      });
      setAiAnswer(res.final_answer);
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI service unavailable for document Q&A");
    } finally {
      setAiAnswering(false);
    }
  };

  const analyzedCount = docs.filter((d) => d.analysisStatus === "completed").length;

  return (
    <div className="min-h-screen bg-dark-950 text-white flex flex-col">
      <AppNavbar brandName="NEXUS AI" />
      <div className="flex flex-1 overflow-hidden">
        <StorageLayout>
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-4">
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-white">Storage AI Intelligence</h1>
              <p className="mt-1 text-sm text-dark-300">
                Analyze real uploaded documents with the AI service ({analyzedCount}/{docs.length} summarized).
              </p>
            </div>
            <div className="flex items-center gap-3">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search documents…"
                className="rounded-xl border border-white/[0.08] bg-dark-800/60 px-3 py-2 text-xs text-white placeholder:text-dark-400 focus:border-brand-500/60 focus:outline-none"
              />
              <Link
                href="/storage/upload"
                className="rounded-xl bg-brand-600 hover:bg-brand-500 px-4 py-2 text-xs font-semibold text-white transition-colors"
              >
                + Upload File
              </Link>
            </div>
          </div>

          {error && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void loadFiles()}
                className="rounded-lg bg-red-500/20 px-3 py-1 font-semibold hover:bg-red-500/30"
              >
                Retry
              </button>
            </div>
          )}

          {loading ? (
            <div className="rounded-2xl border border-white/[0.06] bg-dark-900/60 p-10 text-center text-sm text-dark-300">
              Loading uploaded documents…
            </div>
          ) : filteredDocs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 p-12 text-center">
              <p className="text-sm font-semibold text-white">No uploaded documents found</p>
              <p className="text-xs text-dark-400 mt-1">Upload files in Storage to run AI summarization and Q&A.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {filteredDocs.map((doc) => (
                  <div
                    key={doc.id}
                    onClick={() => setSelectedId(doc.id)}
                    className={cn(
                      "rounded-2xl border p-5 cursor-pointer transition-all",
                      selectedId === doc.id
                        ? "border-brand-500/50 bg-brand-500/8"
                        : "border-white/[0.08] bg-dark-900/60 hover:border-white/15"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-xs text-dark-400">{formatBytes(doc.sizeBytes)}</span>
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-[10px] font-bold border",
                          doc.analysisStatus === "completed"
                            ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                            : doc.analysisStatus === "failed"
                              ? "bg-red-500/10 text-red-400 border-red-500/20"
                              : "bg-dark-700 text-dark-300 border-dark-600"
                        )}
                      >
                        {doc.analysisStatus}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-white truncate mb-3">{doc.name}</p>
                    <button
                      type="button"
                      disabled={analyzing}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleAnalyze(doc);
                      }}
                      className="w-full rounded-xl bg-brand-600 hover:bg-brand-500 disabled:opacity-50 py-2 text-xs font-semibold text-white transition-colors"
                    >
                      {doc.analysisStatus === "analyzing" ? "Analyzing…" : "Analyze with AI"}
                    </button>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl border border-white/[0.08] bg-dark-900/60 p-5 space-y-4">
                {selectedDoc ? (
                  <>
                    <div>
                      <p className="text-xs text-dark-400 uppercase tracking-wider">Selected Document</p>
                      <h3 className="text-sm font-bold text-white mt-1 break-words">{selectedDoc.name}</h3>
                    </div>
                    {selectedDoc.aiSummary ? (
                      <div className="rounded-xl bg-dark-950/70 border border-white/[0.06] p-3 text-xs text-slate-300 whitespace-pre-wrap">
                        {selectedDoc.aiSummary}
                      </div>
                    ) : (
                      <p className="text-xs text-dark-400">Click &quot;Analyze with AI&quot; to generate a live summary.</p>
                    )}
                    <div className="space-y-2 pt-2 border-t border-white/[0.06]">
                      <textarea
                        rows={3}
                        value={question}
                        onChange={(e) => setQuestion(e.target.value)}
                        placeholder="Ask a question about this document…"
                        className="w-full rounded-xl border border-white/[0.08] bg-dark-950 px-3 py-2 text-xs text-white focus:border-brand-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={aiAnswering || !question.trim()}
                        onClick={() => void handleAskAI()}
                        className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 py-2 text-xs font-semibold text-white"
                      >
                        {aiAnswering ? "Thinking…" : "Ask AI"}
                      </button>
                      {aiAnswer && (
                        <div className="rounded-xl bg-indigo-500/10 border border-indigo-500/20 p-3 text-xs text-indigo-100 whitespace-pre-wrap">
                          {aiAnswer}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-dark-400">Select a document to inspect or ask questions.</p>
                )}
              </div>
            </div>
          )}
        </StorageLayout>
      </div>
    </div>
  );
}
