"use client";

import { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { ADMIN_SUBNAV } from "@/lib/admin-ui";
import { Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";

interface AdminPromptItem {
  id: string;
  name: string;
  slug: string;
  scope: string;
  category: string;
  enforcement: string;
  content: string;
  enabled: boolean;
  version: number;
  updatedAt: string;
}

export default function AdminPromptsPage() {
  const [prompts, setPrompts] = useState<AdminPromptItem[]>([]);
  const [scopeFilter, setScopeFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [scope, setScope] = useState("GLOBAL");
  const [category, setCategory] = useState("SAFETY");
  const [enforcement, setEnforcement] = useState("STRICT");
  const [content, setContent] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(
        `/api/admin/prompts?scope=${encodeURIComponent(scopeFilter)}`,
        { cache: "no-store" },
      );
      const json = (await res.json()) as {
        success?: boolean;
        data?: AdminPromptItem[];
        error?: string;
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }
      setPrompts(json.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load prompts");
    } finally {
      setLoading(false);
    }
  }, [scopeFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const createPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId("create");
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/prompts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, scope, category, enforcement, content }),
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      setName("");
      setContent("");
      setShowForm(false);
      setNotice("Prompt directive created.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create prompt");
    } finally {
      setBusyId(null);
    }
  };

  const togglePrompt = async (p: AdminPromptItem) => {
    setBusyId(p.id);
    setError("");
    try {
      const res = await fetch("/api/admin/prompts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: p.id, enabled: !p.enabled }),
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusyId(null);
    }
  };

  const deletePrompt = async (id: string) => {
    setBusyId(id);
    setError("");
    try {
      const res = await fetch(`/api/admin/prompts?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ModuleLayout
      title="Prompt Management & Safety Guardrails"
      subtitle="Configure versioned global, agent, workflow & RAG system directives persisted in PostgreSQL"
      subnav={ADMIN_SUBNAV}
      actions={
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="px-3 py-1.5 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> New Prompt Directive
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-200">
            {notice}
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          {["ALL", "GLOBAL", "AGENT", "WORKFLOW", "RAG"].map((sc) => (
            <button
              key={sc}
              type="button"
              onClick={() => setScopeFilter(sc)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                scopeFilter === sc
                  ? "bg-indigo-600 text-white border-indigo-500"
                  : "bg-slate-900/60 text-slate-400 border-slate-800"
              }`}
            >
              {sc}
            </button>
          ))}
        </div>

        {showForm && (
          <form
            onSubmit={createPrompt}
            className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 space-y-3"
          >
            <h3 className="text-sm font-bold text-white">Create Guardrail / System Prompt</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                required
                placeholder="Directive name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value)}
                className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white"
              >
                <option value="GLOBAL">GLOBAL</option>
                <option value="AGENT">AGENT</option>
                <option value="WORKFLOW">WORKFLOW</option>
                <option value="RAG">RAG</option>
              </select>
              <select
                value={enforcement}
                onChange={(e) => setEnforcement(e.target.value)}
                className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white"
              >
                <option value="STRICT">STRICT</option>
                <option value="ADVISORY">ADVISORY</option>
              </select>
            </div>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              <option value="SAFETY">SAFETY</option>
              <option value="GUARDRAIL">GUARDRAIL</option>
              <option value="SYSTEM">SYSTEM</option>
              <option value="DOMAIN">DOMAIN</option>
            </select>
            <textarea
              required
              rows={3}
              placeholder="Prompt instruction or guardrail policy…"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={busyId === "create"}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
            >
              Save Prompt Directive
            </button>
          </form>
        )}

        <div className="space-y-3">
          {prompts.map((p) => (
            <div
              key={p.id}
              className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <ShieldCheck className={`w-4 h-4 ${p.enabled ? "text-emerald-400" : "text-slate-500"}`} />
                  <h4 className="text-sm font-bold text-white">{p.name}</h4>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">
                    {p.scope} · {p.enforcement} · v{p.version}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{p.content}</p>
              </div>
              <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                <button
                  type="button"
                  disabled={busyId === p.id}
                  onClick={() => void togglePrompt(p)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                    p.enabled
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                      : "border-slate-700 bg-slate-800 text-slate-400"
                  }`}
                >
                  {p.enabled ? "Enabled" : "Disabled"}
                </button>
                <button
                  type="button"
                  disabled={busyId === p.id}
                  onClick={() => void deletePrompt(p.id)}
                  className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20"
                  aria-label={`Delete ${p.name}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </ModuleLayout>
  );
}
