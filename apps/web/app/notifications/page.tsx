"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppNavbar } from "@/components/layout/AppNavbar";
import { AppSidebar } from "@/components/sidebar/AppSidebar";

type FilterKind = "all" | "unread" | "workflow" | "document" | "agent" | "system";

interface Notif {
  id: string;
  kind: string;
  category: string;
  title: string;
  body: string;
  read: boolean;
  deepLink: string | null;
  webPath: string | null;
  channelsDelivered: string[];
  createdAt: string;
}

interface NotificationPrefs {
  inAppEnabled: boolean;
  emailEnabled: boolean;
  pushEnabled: boolean;
  smsEnabled: boolean;
  workflowCompleted: boolean;
  workflowFailed: boolean;
  documentProcessed: boolean;
  documentFailed: boolean;
  systemAlerts: boolean;
  digestFrequency: string;
  phoneNumber: string | null;
}

interface Capabilities {
  emailConfigured: boolean;
  pushConfigured: boolean;
  smsConfigured: boolean;
  emailProvider: string | null;
  pushProvider: string | null;
}

const categoryEmoji: Record<string, string> = {
  workflow: "⚡",
  document: "📄",
  agent: "🤖",
  system: "🖥️",
};

function relativeTime(iso: string) {
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export default function NotificationsPage() {
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKind>("all");
  const [showPrefs, setShowPrefs] = useState(false);
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [caps, setCaps] = useState<Capabilities | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/notifications?filter=${filter}`);
      const d = (await res.json()) as {
        success: boolean;
        data?: Notif[];
        capabilities?: Capabilities;
        error?: string;
      };
      if (!res.ok || !d.success) {
        throw new Error(d.error || "Failed to load notifications");
      }
      setNotifs(d.data ?? []);
      if (d.capabilities) setCaps(d.capabilities);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load notifications");
    } finally {
      setLoading(false);
    }
  }, [filter]);

  const loadPreferences = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications/preferences");
      const d = (await res.json()) as {
        success: boolean;
        data?: NotificationPrefs;
        capabilities?: Capabilities;
      };
      if (d.success && d.data) setPrefs(d.data);
      if (d.capabilities) setCaps(d.capabilities);
    } catch {
      // keep existing
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
    void loadPreferences();
  }, [loadNotifications, loadPreferences]);

  useEffect(() => {
    const es = new EventSource("/api/notifications/stream");
    es.addEventListener("notification", (evt) => {
      try {
        const item = JSON.parse((evt as MessageEvent).data) as Notif;
        setNotifs((prev) => [item, ...prev.filter((p) => p.id !== item.id)]);
      } catch {
        // ignore malformed frame
      }
    });
    return () => es.close();
  }, []);

  const unreadCount = notifs.filter((n) => !n.read).length;

  const markAll = async () => {
    setNotifs((ns) => ns.map((n) => ({ ...n, read: true })));
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "read-all" }),
    }).catch(() => {});
  };

  const markOne = async (id: string) => {
    setNotifs((ns) => ns.map((n) => (n.id === id ? { ...n, read: true } : n)));
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "read", id }),
    }).catch(() => {});
  };

  const updatePref = async (patch: Partial<NotificationPrefs>) => {
    if (!prefs) return;
    const next = { ...prefs, ...patch };
    setPrefs(next);
    setSavingPrefs(true);
    try {
      const res = await fetch("/api/notifications/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const d = (await res.json()) as { success: boolean; data?: NotificationPrefs };
      if (d.success && d.data) setPrefs(d.data);
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-dark-950 dark:text-gray-100 flex flex-col">
      <AppNavbar brandName="NEXUS AI" />
      <div className="flex flex-1 min-w-0">
        <AppSidebar />
        <main className="flex-1 p-4 sm:p-8 space-y-6 overflow-y-auto min-w-0 max-w-7xl mx-auto w-full">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                Notifications
              </h1>
              <p className="text-slate-500 dark:text-gray-400 text-sm mt-1">
                {loading
                  ? "Loading..."
                  : unreadCount > 0
                    ? `${unreadCount} unread persistent alert${unreadCount > 1 ? "s" : ""}`
                    : "All caught up"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowPrefs((v) => !v)}
                className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:bg-gray-900 dark:border-white/10 dark:text-gray-200 dark:hover:bg-gray-800"
              >
                {showPrefs ? "Hide Preferences" : "Preferences"}
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAll}
                  className="px-3 py-1.5 rounded-xl bg-brand-50 border border-brand-200 text-xs text-brand-700 font-semibold hover:bg-brand-100 dark:bg-brand-600/20 dark:border-brand-500/30 dark:text-brand-300 dark:hover:bg-brand-600/30"
                >
                  Mark all read
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 rounded-xl bg-white border border-slate-200 dark:bg-gray-900 dark:border-white/[0.06] p-1 w-full sm:w-fit">
            {(["all", "unread", "workflow", "document", "agent", "system"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors ${
                  filter === f ? "bg-brand-600 text-white" : "text-slate-600 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white"
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          {showPrefs && prefs && (
            <section className="rounded-2xl border border-white/10 bg-gray-900/60 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-white">Notification Delivery Preferences</h2>
                  <p className="text-xs text-gray-400">
                    Channels: In-App (active) · Email ({caps?.emailConfigured ? `active via ${caps.emailProvider}` : "not configured"}) · Push ({caps?.pushConfigured ? `active via ${caps.pushProvider}` : "not configured"}) · SMS ({caps?.smsConfigured ? "active" : "not configured"})
                  </p>
                </div>
                {savingPrefs && <span className="text-xs text-brand-400">Saving…</span>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {[
                  { key: "inAppEnabled", label: "In-App Inbox" },
                  { key: "emailEnabled", label: "Email Alerts" },
                  { key: "pushEnabled", label: "Mobile Push Alerts" },
                  { key: "workflowCompleted", label: "Workflow Completed" },
                  { key: "workflowFailed", label: "Workflow Failed" },
                  { key: "documentProcessed", label: "Document Indexed" },
                  { key: "documentFailed", label: "Document Failed" },
                  { key: "systemAlerts", label: "System & Security" },
                ].map((item) => {
                  const k = item.key as keyof NotificationPrefs;
                  const checked = Boolean(prefs[k]);
                  return (
                    <label
                      key={item.key}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-gray-950/60 px-3 py-2 cursor-pointer"
                    >
                      <span className="font-medium text-gray-200">{item.label}</span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => void updatePref({ [k]: e.target.checked })}
                        className="accent-brand-500 h-4 w-4"
                      />
                    </label>
                  );
                })}
              </div>
            </section>
          )}

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300 flex items-center justify-between">
              <span>{error}</span>
              <button type="button" onClick={loadNotifications} className="underline text-xs font-semibold">
                Retry
              </button>
            </div>
          )}

          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="rounded-2xl border border-white/[0.04] bg-gray-900/30 px-5 py-4 animate-pulse h-20"
                />
              ))}
            </div>
          ) : notifs.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 bg-gray-900/40 py-16 text-center">
              <p className="text-4xl mb-4">🔔</p>
              <p className="text-white font-semibold">
                No {filter === "unread" ? "unread " : ""}notifications
              </p>
              <p className="text-gray-400 text-sm mt-1">
                Workflow completions, failures, and document indexing updates appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {notifs.map((n) => (
                <div
                  key={n.id}
                  onClick={() => void markOne(n.id)}
                  className={`flex items-start gap-4 rounded-2xl border p-4 sm:p-5 cursor-pointer transition-all ${
                    n.read
                      ? "border-white/[0.04] bg-gray-900/30 hover:bg-gray-900/50"
                      : "border-brand-500/30 bg-brand-500/10 hover:bg-brand-500/15"
                  }`}
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gray-900 text-xl">
                    {categoryEmoji[n.category] ?? "🔔"}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-white">{n.title}</p>
                      {!n.read && <span className="h-2 w-2 rounded-full bg-brand-500 shrink-0" />}
                    </div>
                    <p className="mt-0.5 text-xs text-gray-300 leading-relaxed">{n.body}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-gray-400">
                      <span>{relativeTime(n.createdAt)}</span>
                      <span>Channels: {n.channelsDelivered.join(", ")}</span>
                      {n.webPath && (
                        <Link
                          href={n.webPath}
                          onClick={(e) => e.stopPropagation()}
                          className="text-brand-400 hover:underline font-medium"
                        >
                          Open →
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
