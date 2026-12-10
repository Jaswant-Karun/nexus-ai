"use client";

import React, { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";

interface JobInfo {
  id: string;
  jobType: string;
  status: string;
  progress: number;
  attempts?: number;
  maxAttempts?: number;
  errorMessage?: string | null;
}

interface KnowledgeDocItem {
  id: string;
  title: string;
  sourceUrl?: string | null;
  mimeType: string;
  status: string;
  chunkCount: number;
  sizeBytes: number;
  ocrUsed?: boolean;
  errorMessage?: string | null;
  virusScanStatus?: string | null;
  metadata?: Record<string, unknown> | null;
  jobs?: JobInfo[];
  createdAt: string;
}

interface SearchHit {
  chunkId: string;
  vectorId: string;
  documentId: string;
  title: string;
  sourceUrl?: string | null;
  mimeType: string;
  chunkIndex: number;
  text: string;
  score: number;
  semanticScore: number;
  lexicalScore: number;
  rerankScore?: number;
}

interface QaResponse {
  query: string;
  answer: string;
  grounded: boolean;
  citations: SearchHit[];
  modelUsed: string;
  providerUsed: string;
  retrievalMode: string;
  reranked: boolean;
}

const subnav = [
  { label: "Document Library & RAG", href: "/knowledge" },
  { label: "Semantic Search", href: "/search/semantic" },
  { label: "Storage Files", href: "/storage/files" },
  { label: "Knowledge Graph", href: "/knowledge-graph" },
];

function badgeStyle(status: string): string {
  switch (status.toUpperCase()) {
    case "INDEXED":
    case "COMPLETED":
    case "CLEAN":
      return "border-emerald-500/30 bg-emerald-500/15 text-emerald-300";
    case "PROCESSING":
      return "border-cyan-500/30 bg-cyan-500/15 text-cyan-300";
    case "FAILED":
    case "INFECTED":
      return "border-rose-500/30 bg-rose-500/15 text-rose-300";
    default:
      return "border-amber-500/30 bg-amber-500/15 text-amber-300";
  }
}

export default function KnowledgeRagPage() {
  const [docs, setDocs] = useState<KnowledgeDocItem[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [uploadSuccess, setUploadSuccess] = useState("");

  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"hybrid" | "semantic" | "keyword">("hybrid");
  const [rerank, setRerank] = useState(true);
  const [searching, setSearching] = useState(false);
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searchError, setSearchError] = useState("");

  const [question, setQuestion] = useState("");
  const [answering, setAnswering] = useState(false);
  const [qaResult, setQaResult] = useState<QaResponse | null>(null);
  const [qaError, setQaError] = useState("");
  const [busyDocId, setBusyDocId] = useState<string | null>(null);

  const loadDocuments = useCallback(async () => {
    try {
      const res = await fetch("/api/knowledge", { credentials: "include", cache: "no-store" });
      if (!res.ok) return;
      const payload = (await res.json()) as { data?: KnowledgeDocItem[] };
      if (Array.isArray(payload.data)) {
        setDocs(payload.data);
      }
    } finally {
      setLoadingDocs(false);
    }
  }, []);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  // Poll automatically while any document is PENDING or PROCESSING
  useEffect(() => {
    const hasActive = docs.some((d) => d.status === "PENDING" || d.status === "PROCESSING");
    if (!hasActive) return;
    const timer = setInterval(() => {
      void loadDocuments();
    }, 3000);
    return () => clearInterval(timer);
  }, [docs, loadDocuments]);

  async function handleFileUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setUploading(true);
    setUploadError("");
    setUploadSuccess("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/knowledge", {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      const payload = (await res.json().catch(() => null)) as { error?: string; data?: KnowledgeDocItem } | null;
      if (!res.ok) {
        throw new Error(payload?.error ?? `Upload failed (HTTP ${res.status})`);
      }
      setUploadSuccess(`Uploaded "${file.name}". Background threat scan, extraction, and Qdrant indexing started.`);
      await loadDocuments();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(docId: string) {
    if (busyDocId) return;
    setBusyDocId(docId);
    try {
      const res = await fetch(`/api/knowledge/${encodeURIComponent(docId)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        setDocs((prev) => prev.filter((d) => d.id !== docId));
      }
    } finally {
      setBusyDocId(null);
    }
  }

  async function handleRetry(docId: string) {
    if (busyDocId) return;
    setBusyDocId(docId);
    try {
      await fetch(`/api/knowledge/${encodeURIComponent(docId)}/retry`, {
        method: "POST",
        credentials: "include",
      });
      await loadDocuments();
    } finally {
      setBusyDocId(null);
    }
  }

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (query.trim().length < 2 || searching) return;
    setSearching(true);
    setSearchError("");
    try {
      const res = await fetch("/api/knowledge/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ query: query.trim(), mode, rerank, topK: 8 }),
      });
      const payload = (await res.json().catch(() => null)) as { hits?: SearchHit[]; error?: string } | null;
      if (!res.ok) throw new Error(payload?.error ?? "Search failed");
      setSearchHits(payload?.hits ?? []);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setSearching(false);
    }
  }

  async function handleAskQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (question.trim().length < 2 || answering) return;
    setAnswering(true);
    setQaError("");
    try {
      const res = await fetch("/api/knowledge/qa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ query: question.trim(), mode, rerank, topK: 5 }),
      });
      const payload = (await res.json().catch(() => null)) as { data?: QaResponse; error?: string } | null;
      if (!res.ok || !payload?.data) throw new Error(payload?.error ?? "Question answering failed");
      setQaResult(payload.data);
    } catch (err) {
      setQaError(err instanceof Error ? err.message : "Failed to generate grounded answer");
    } finally {
      setAnswering(false);
    }
  }

  return (
    <ModuleLayout
      title="Document Intelligence & Hybrid RAG"
      subtitle="Upload PDF, DOCX, TXT, Markdown, CSV, or JSON for automated scanning, chunking, unified embeddings, Qdrant indexing, and cited QA"
      subnav={subnav}
    >
      <div className="space-y-6">
        {/* Upload & Ingestion Strip */}
        <section className="rounded-2xl border border-white/[0.08] bg-slate-900/60 p-4 sm:p-5 space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Upload className="w-4 h-4 text-brand-400 shrink-0" /> Upload &amp; Auto-Index Document
              </h2>
              <p className="text-xs text-slate-400 mt-0.5 break-words">
                Supported: PDF (with OCR fallback when configured), DOCX, TXT, MD, CSV, JSON. Malware scan + Qdrant vectors run automatically.
              </p>
            </div>
            <label className="inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-500 transition shrink-0">
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              <span>{uploading ? "Uploading..." : "Select File"}</span>
              <input
                type="file"
                accept=".pdf,.docx,.txt,.md,.markdown,.csv,.json,.png,.jpg,.jpeg,.webp"
                onChange={handleFileUpload}
                disabled={uploading}
                className="sr-only"
              />
            </label>
          </div>
          {uploadError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="break-words">{uploadError}</span>
            </div>
          )}
          {uploadSuccess && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span className="break-words">{uploadSuccess}</span>
            </div>
          )}
        </section>

        {/* Grounded Document Q&A */}
        <section className="rounded-2xl border border-white/[0.08] bg-slate-900/60 p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" /> Ask Documents (Citation-Grounded RAG)
          </h2>
          <form onSubmit={handleAskQuestion} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask a question grounded strictly in your indexed documents..."
              className="flex-1 rounded-xl border border-white/10 bg-slate-950 px-3.5 py-2.5 text-xs sm:text-sm text-white outline-none focus:border-emerald-500/60"
            />
            <button
              type="submit"
              disabled={answering || question.trim().length < 2}
              className="min-h-[40px] rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 shrink-0"
            >
              {answering ? "Synthesizing..." : "Ask with Citations"}
            </button>
          </form>
          {qaError && <p className="text-xs text-rose-300">{qaError}</p>}
          {qaResult && (
            <div className="space-y-3 rounded-xl border border-white/[0.06] bg-slate-950/70 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${qaResult.grounded ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300" : "border-amber-500/30 bg-amber-500/15 text-amber-300"}`}>
                  {qaResult.grounded ? `Grounded • ${qaResult.retrievalMode}${qaResult.reranked ? " + rerank" : ""}` : "No Relevant Evidence Found"}
                </span>
                {qaResult.providerUsed !== "none" && (
                  <span className="font-mono text-[10px] text-slate-400">
                    {qaResult.providerUsed} / {qaResult.modelUsed}
                  </span>
                )}
              </div>
              <pre className="whitespace-pre-wrap break-words font-sans text-xs sm:text-sm leading-6 text-slate-100">
                {qaResult.answer}
              </pre>
              {qaResult.citations.length > 0 && (
                <div className="space-y-1.5 border-t border-white/[0.06] pt-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Verified Citations ({qaResult.citations.length})
                  </p>
                  {qaResult.citations.map((c, idx) => (
                    <div key={`${c.chunkId}-${idx}`} className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-white">[{idx + 1}] {c.title} (chunk #{c.chunkIndex})</span>
                        <span className="font-mono text-[10px] text-emerald-300">{Math.round(c.score * 100)}% relevance</span>
                      </div>
                      <p className="mt-1 text-slate-300 break-words">{c.text}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Hybrid Search + Library Split */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Search Panel */}
          <section className="min-w-0 rounded-2xl border border-white/[0.08] bg-slate-900/60 p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Search className="w-4 h-4 text-cyan-400 shrink-0" /> Hybrid Vector + BM25 Search
            </h2>
            <form onSubmit={handleSearch} className="space-y-2.5">
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search indexed chunks..."
                  className="flex-1 rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-cyan-500/60"
                />
                <button
                  type="submit"
                  disabled={searching || query.trim().length < 2}
                  className="min-h-[38px] rounded-xl bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
                >
                  {searching ? "Searching..." : "Search"}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                {(["hybrid", "semantic", "keyword"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={`rounded-lg px-2.5 py-1 capitalize border ${mode === m ? "border-cyan-500/40 bg-cyan-500/20 text-cyan-200" : "border-white/10 text-slate-400"}`}
                  >
                    {m}
                  </button>
                ))}
                <label className="ml-auto flex items-center gap-1.5 text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={rerank} onChange={(e) => setRerank(e.target.checked)} className="accent-cyan-500" />
                  Rerank
                </label>
              </div>
            </form>
            {searchError && <p className="text-xs text-rose-300">{searchError}</p>}
            {searchHits.length === 0 ? (
              <p className="text-xs text-slate-400 py-4">Run a query to inspect matching chunks and relevance breakdowns.</p>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {searchHits.map((h) => (
                  <div key={h.chunkId} className="rounded-xl border border-white/[0.06] bg-slate-950/70 p-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-white break-words">{h.title} (#{h.chunkIndex})</span>
                      <span className="font-mono text-[10px] text-cyan-300">
                        score {h.score.toFixed(2)} (vec {h.semanticScore.toFixed(2)} • bm25 {h.lexicalScore.toFixed(2)})
                      </span>
                    </div>
                    <p className="text-slate-300 break-words">{h.text}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Document Library */}
          <section className="min-w-0 rounded-2xl border border-white/[0.08] bg-slate-900/60 p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <FileText className="w-4 h-4 text-brand-400 shrink-0" /> Document Library ({docs.length})
              </h2>
              <button
                type="button"
                onClick={() => void loadDocuments()}
                className="rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" /> Refresh
              </button>
            </div>
            {loadingDocs ? (
              <div className="space-y-2 animate-pulse">
                <div className="h-16 rounded-xl bg-white/[0.05]" />
                <div className="h-16 rounded-xl bg-white/[0.05]" />
              </div>
            ) : docs.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">No documents indexed in this organization yet.</p>
            ) : (
              <div className="space-y-2.5 max-h-[28rem] overflow-y-auto pr-1">
                {docs.map((doc) => (
                  <div key={doc.id} className="rounded-xl border border-white/[0.07] bg-slate-950/70 p-3 text-xs space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-white truncate">{doc.title}</p>
                        <p className="text-[11px] text-slate-400">
                          {doc.chunkCount} chunks • {(doc.sizeBytes / 1024).toFixed(1)} KB
                          {doc.ocrUsed ? " • OCR" : ""}
                          {doc.virusScanStatus ? ` • Scan: ${doc.virusScanStatus}` : ""}
                        </p>
                      </div>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badgeStyle(doc.status)}`}>
                        {doc.status}
                      </span>
                    </div>
                    {doc.errorMessage && (
                      <p className="text-[11px] text-amber-300 break-words">{doc.errorMessage}</p>
                    )}
                    {doc.jobs && doc.jobs.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {doc.jobs.map((j) => (
                          <span key={j.id} className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] ${badgeStyle(j.status)}`}>
                            <Clock className="w-2.5 h-2.5" /> {j.jobType}: {j.status}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {(doc.status === "FAILED" || doc.status === "PENDING") && (
                        <button
                          type="button"
                          disabled={busyDocId === doc.id}
                          onClick={() => void handleRetry(doc.id)}
                          className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
                        >
                          Retry Processing
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyDocId === doc.id}
                        onClick={() => void handleDelete(doc.id)}
                        className="ml-auto inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                      >
                        <Trash2 className="w-3 h-3" /> Delete &amp; Clean Vectors
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </ModuleLayout>
  );
}
