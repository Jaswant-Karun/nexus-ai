"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AppNavbar } from "@/components/layout/AppNavbar";
import { StorageLayout } from "@/components/storage/StorageLayout";
import { FileCard } from "@/components/storage/FileCard";
import { StorageEmptyState } from "@/components/storage/StorageEmptyState";
import { CATEGORY_META } from "@/lib/storage";
import { cn } from "@/lib/utils";
import type { FileCategory, StorageFile } from "@/types/storage";

const CATEGORIES = Object.keys(CATEGORY_META) as FileCategory[];

interface SemanticHit {
  chunkId: string;
  documentId: string;
  storageFileId?: string | null;
  title: string;
  chunkIndex: number;
  text: string;
  score: number;
}

export default function SearchPage() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<FileCategory | "all">("all");
  const [mode, setMode] = useState<"keyword" | "semantic">("semantic");
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [fileResults, setFileResults] = useState<StorageFile[]>([]);
  const [chunkResults, setChunkResults] = useState<SemanticHit[]>([]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || loading) return;
    setLoading(true);
    setError("");
    setSearched(true);
    try {
      if (mode === "keyword") {
        const params = new URLSearchParams({ q: query.trim() });
        if (category !== "all") params.set("category", category);
        const res = await fetch(`/api/storage/files?${params.toString()}`, { credentials: "include" });
        const payload = (await res.json().catch(() => null)) as { data?: StorageFile[]; error?: string } | null;
        if (!res.ok) throw new Error(payload?.error ?? "File search failed");
        setFileResults(payload?.data ?? []);
        setChunkResults([]);
      } else {
        const res = await fetch("/api/knowledge/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ query: query.trim(), mode: "hybrid", rerank: true, topK: 10 }),
        });
        const payload = (await res.json().catch(() => null)) as { hits?: SemanticHit[]; error?: string } | null;
        if (!res.ok) throw new Error(payload?.error ?? "Semantic search failed");
        setChunkResults(payload?.hits ?? []);
        setFileResults([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-dark-950 text-white flex flex-col">
      <AppNavbar brandName="NEXUS AI" />
      <div className="flex flex-1 overflow-hidden">
        <StorageLayout>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">Search Files &amp; Knowledge</h1>
            <p className="mt-1 text-sm text-dark-300">Search real uploaded storage files or run hybrid vector + BM25 search inside extracted documents.</p>
          </div>

          <form onSubmit={handleSearch} className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-dark-400 text-lg">🔍</span>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by filename, extracted content, or semantic question…"
                  className="w-full rounded-2xl border border-white/10 bg-dark-800/80 pl-11 pr-4 py-3 text-sm sm:text-base text-white placeholder:text-dark-400 focus:border-brand-500/60 focus:outline-none focus:ring-2 focus:ring-brand-500/20 transition"
                />
              </div>
              <button
                type="submit"
                disabled={loading || !query.trim()}
                className="min-h-[44px] rounded-2xl bg-gradient-to-r from-brand-500 to-brand-700 hover:from-brand-400 hover:to-brand-600 px-6 text-sm font-semibold text-white shadow-lg shadow-brand-600/30 transition-all disabled:opacity-50"
              >
                {loading ? "Searching..." : "Search"}
              </button>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex rounded-xl border border-white/10 bg-dark-800/80 p-0.5">
                {(["semantic", "keyword"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={cn(
                      "rounded-lg px-4 py-1.5 text-xs font-medium capitalize transition-colors",
                      mode === m ? "bg-brand-600 text-white" : "text-dark-300 hover:text-white",
                    )}
                  >
                    {m === "semantic" ? "🧠 Hybrid RAG" : "🔤 Filename"}
                  </button>
                ))}
              </div>
              {mode === "keyword" && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(["all", ...CATEGORIES] as const).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCategory(c)}
                      className={cn(
                        "rounded-full px-3 py-1 text-xs font-medium transition-colors capitalize",
                        category === c ? "bg-brand-600 text-white" : "border border-white/10 text-dark-300 hover:text-white",
                      )}
                    >
                      {c === "all" ? "All Types" : `${CATEGORY_META[c as FileCategory].icon} ${CATEGORY_META[c as FileCategory].label}`}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </form>

          {error && <p className="text-xs text-rose-300">{error}</p>}

          {searched && !loading && (
            <div>
              {mode === "keyword" ? (
                fileResults.length === 0 ? (
                  <StorageEmptyState icon="🔍" title="No matching files" description="Try another filename or switch to Hybrid RAG search." />
                ) : (
                  <div className="space-y-2">
                    {fileResults.map((f) => (
                      <FileCard key={f.id} file={f} view="list" onOpen={(file) => router.push(`/storage/file/${file.id}`)} />
                    ))}
                  </div>
                )
              ) : chunkResults.length === 0 ? (
                <StorageEmptyState icon="🧠" title="No relevant document passages" description="Upload and index documents to search inside them." />
              ) : (
                <div className="space-y-2.5">
                  {chunkResults.map((hit) => (
                    <div key={hit.chunkId} className="rounded-2xl border border-white/[0.08] bg-dark-900/70 p-4 space-y-1.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-white">{hit.title} (Chunk #{hit.chunkIndex})</span>
                        <span className="font-mono text-emerald-400">{Math.round(hit.score * 100)}% relevance</span>
                      </div>
                      <p className="text-dark-300 break-words">{hit.text}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </StorageLayout>
      </div>
    </div>
  );
}
