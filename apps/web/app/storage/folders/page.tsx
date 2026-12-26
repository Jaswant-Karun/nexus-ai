'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AppNavbar } from '@/components/layout/AppNavbar';
import { StorageLayout } from '@/components/storage/StorageLayout';
import { authFetch } from '@/lib/auth-fetch';
import { FolderPlus, Trash2, AlertCircle } from 'lucide-react';

interface FolderItem {
  id: string;
  name: string;
  path: string;
  fileCount: number;
  updatedAt: string;
}

export default function FoldersPage() {
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadFolders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/storage/folders');
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: FolderItem[];
        error?: string;
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to load folders (${res.status})`);
      }
      setFolders(json.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load folders');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFolders();
  }, [loadFolders]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating || !newName.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const res = await authFetch('/api/storage/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName.trim() }),
      });
      const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to create folder (${res.status})`);
      }
      setNewName('');
      await loadFolders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create folder');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (deletingId) return;
    setDeletingId(id);
    setError(null);
    try {
      const res = await authFetch('/api/storage/folders', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to delete folder (${res.status})`);
      }
      await loadFolders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete folder');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="min-h-screen bg-dark-950 text-white flex flex-col">
      <AppNavbar brandName="NEXUS AI" />
      <div className="flex flex-1 overflow-hidden">
        <StorageLayout>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight text-white">Folders</h1>
              <p className="mt-1 text-sm text-dark-300">Organize uploaded documents in PostgreSQL-backed workspace folders.</p>
            </div>
            <form onSubmit={handleCreate} className="flex items-center gap-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="New folder name…"
                className="rounded-xl border border-white/10 bg-dark-900 px-3 py-2 text-xs text-white focus:border-brand-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={creating || !newName.trim()}
                className="rounded-xl bg-brand-600 hover:bg-brand-500 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <FolderPlus className="w-3.5 h-3.5" /> {creating ? 'Creating…' : 'Create Folder'}
              </button>
            </form>
          </div>

          {error && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
              <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {error}
              </span>
              <button
                type="button"
                onClick={() => void loadFolders()}
                className="rounded-lg bg-red-500/20 px-3 py-1 font-semibold hover:bg-red-500/30"
              >
                Retry
              </button>
            </div>
          )}

          {loading ? (
            <div className="rounded-2xl border border-white/[0.06] bg-dark-900/60 p-10 text-center text-sm text-dark-300">
              Loading folders…
            </div>
          ) : folders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 p-12 text-center">
              <p className="text-sm font-semibold text-white">No folders yet</p>
              <p className="text-xs text-dark-400 mt-1">Create a folder above to organize your files.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {folders.map((folder) => (
                <div
                  key={folder.id}
                  className="rounded-2xl border border-white/[0.08] bg-dark-900/60 p-5 flex items-start justify-between gap-3"
                >
                  <Link href={`/storage/files?folderId=${encodeURIComponent(folder.id)}`} className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white truncate">📁 {folder.name}</p>
                    <p className="text-xs text-dark-400 mt-1">
                      {folder.path} · {folder.fileCount} files
                    </p>
                  </Link>
                  <button
                    type="button"
                    disabled={deletingId === folder.id}
                    onClick={() => void handleDelete(folder.id)}
                    className="p-2 rounded-lg text-dark-400 hover:text-red-400 hover:bg-white/[0.04] disabled:opacity-50"
                    title="Delete Folder"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </StorageLayout>
      </div>
    </div>
  );
}
