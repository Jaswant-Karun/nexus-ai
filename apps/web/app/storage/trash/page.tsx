"use client";

import { useCallback, useEffect, useState } from "react";
import { AppNavbar } from "@/components/layout/AppNavbar";
import { StorageLayout } from "@/components/storage/StorageLayout";
import { FileIcon } from "@/components/storage/FileIcon";
import { StorageEmptyState } from "@/components/storage/StorageEmptyState";
import { authFetch } from "@/lib/auth-fetch";
import { formatBytes, relativeTime } from "@/lib/storage";
import { cn } from "@/lib/utils";
import type { StorageFile } from "@/types/storage";

export default function TrashPage() {
  const [trashed, setTrashed] = useState<StorageFile[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadTrash = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch("/api/storage/files?trashed=true&pageSize=100");
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: StorageFile[];
        error?: string;
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to load trash (${res.status})`);
      }
      setTrashed(json.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load trash");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTrash();
  }, [loadTrash]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return s;
    });

  const restore = async (ids: string[]) => {
    if (busy || ids.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      for (const id of ids) {
        const res = await authFetch("/api/storage/files", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, action: "restore" }),
        });
        if (!res.ok) {
          const json = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(json.error || "Failed to restore file");
        }
      }
      setSelected(new Set());
      await loadTrash();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Restore failed");
    } finally {
      setBusy(false);
    }
  };

  const deletePermanent = async (ids: string[]) => {
    if (busy || ids.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch("/api/storage/files", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, permanent: true }),
      });
      const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Permanent deletion failed");
      }
      setSelected(new Set());
      await loadTrash();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Permanent deletion failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-dark-950 text-white flex flex-col">
      <AppNavbar brandName="NEXUS AI" />
      <div className="flex flex-1 overflow-hidden">
        <StorageLayout>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight text-white">Trash Bin</h1>
              <p className="mt-1 text-sm text-dark-300">Files are permanently deleted after 30 days. Restore them any time before that.</p>
            </div>
            {trashed.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void deletePermanent(trashed.map((f) => f.id))}
                className="rounded-xl border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 disabled:opacity-50 px-4 py-2 text-sm font-medium text-red-400 transition-colors"
              >
                {busy ? "Working…" : "🗑 Empty Trash"}
              </button>
            )}
          </div>

          {error && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void loadTrash()}
                className="rounded-lg bg-red-500/20 px-3 py-1 text-xs font-semibold hover:bg-red-500/30"
              >
                Retry
              </button>
            </div>
          )}

          {selected.size > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl bg-brand-500/10 border border-brand-500/20 px-4 py-3">
              <span className="text-sm text-brand-400 font-medium">{selected.size} selected</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void restore([...selected])}
                className="rounded-lg bg-brand-600 hover:bg-brand-500 disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-white transition-colors"
              >
                Restore
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void deletePermanent([...selected])}
                className="rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-white transition-colors"
              >
                Delete Permanently
              </button>
            </div>
          )}

          {loading ? (
            <div className="rounded-2xl border border-white/[0.06] bg-dark-900/60 p-8 text-center text-sm text-dark-300">
              Loading trashed files…
            </div>
          ) : trashed.length === 0 ? (
            <StorageEmptyState icon="🗑️" title="Trash is empty" description="Deleted files will appear here. They are kept for 30 days before permanent deletion." />
          ) : (
            <div className="rounded-2xl border border-white/[0.06] bg-dark-900/60 overflow-hidden divide-y divide-white/[0.04]">
              {trashed.map((f) => (
                <div key={f.id} className={cn("flex flex-wrap items-center gap-4 px-5 py-4 transition-colors hover:bg-dark-800/40", selected.has(f.id) && "bg-brand-500/5")}>
                  <input
                    type="checkbox"
                    checked={selected.has(f.id)}
                    onChange={() => toggle(f.id)}
                    className="h-4 w-4 rounded border-white/20 bg-dark-700 accent-brand-500 cursor-pointer"
                  />
                  <FileIcon mimeType={f.mimeType} size="sm" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white truncate">{f.name}</p>
                    <p className="text-xs text-dark-400 mt-0.5">
                      Deleted {f.trashedAt ? relativeTime(f.trashedAt) : "recently"} · {formatBytes(f.sizeBytes)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void restore([f.id])}
                      className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-emerald-400 transition-colors"
                    >
                      Restore
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void deletePermanent([f.id])}
                      className="rounded-lg border border-red-500/20 bg-red-500/10 hover:bg-red-500/20 disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-red-400 transition-colors"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </StorageLayout>
      </div>
    </div>
  );
}
