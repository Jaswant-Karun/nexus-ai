"use client";

import { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { ADMIN_SUBNAV } from "@/lib/admin-ui";
import { Download, RefreshCw, Search } from "lucide-react";

interface AuditLogEntry {
  id: string;
  actorName: string;
  actorRole: string;
  email: string | null;
  event: string;
  ipAddress: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export default function AdminLogsPage() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [search, setSearch] = useState("");
  const [eventFilter, setEventFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (eventFilter) qs.set("event", eventFilter);
      const res = await fetch(`/api/admin/logs?${qs.toString()}`, { cache: "no-store" });
      const json = (await res.json()) as {
        success?: boolean;
        data?: AuditLogEntry[];
        error?: string;
      };
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      setLogs(json.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load audit logs");
    } finally {
      setLoading(false);
    }
  }, [search, eventFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ModuleLayout
      title="Audit & Security Event Logs"
      subtitle="Immutable database-backed SecurityAuditLog records (secrets & token hashes redacted)"
      subnav={ADMIN_SUBNAV}
      actions={
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/admin/logs?format=csv"
            className="px-3 py-1.5 rounded-xl bg-emerald-600/20 border border-emerald-500/30 text-emerald-300 text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </a>
          <button
            type="button"
            onClick={() => void load()}
            className="px-3 py-1.5 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="relative w-full sm:max-w-sm">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search event, email or IP…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "", label: "All" },
              { id: "auth.", label: "Auth" },
              { id: "admin.", label: "Admin" },
              { id: "token.", label: "Tokens" },
            ].map((f) => (
              <button
                key={f.id || "all"}
                type="button"
                onClick={() => setEventFilter(f.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                  eventFilter === f.id
                    ? "bg-indigo-600 text-white border-indigo-500"
                    : "bg-slate-950 text-slate-400 border-slate-800"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-3 sm:p-4 space-y-2 max-h-[540px] overflow-y-auto">
          {loading && logs.length === 0 ? (
            <p className="text-xs text-slate-400 p-3">Loading audit logs...</p>
          ) : logs.length === 0 ? (
            <p className="text-xs text-slate-400 p-3">No audit events recorded for this filter.</p>
          ) : (
            logs.map((l) => (
              <div
                key={l.id}
                className="rounded-xl border border-slate-800/80 bg-slate-900/50 p-3 text-xs space-y-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-indigo-300">{l.event}</span>
                    <span className="text-slate-300">{l.actorName}</span>
                    <span className="text-[10px] font-mono text-slate-500">{l.ipAddress}</span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-500">
                    {new Date(l.createdAt).toLocaleString()}
                  </span>
                </div>
                {l.metadata && Object.keys(l.metadata).length > 0 && (
                  <pre className="text-[10px] font-mono text-slate-400 whitespace-pre-wrap break-all">
                    {JSON.stringify(l.metadata)}
                  </pre>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </ModuleLayout>
  );
}
