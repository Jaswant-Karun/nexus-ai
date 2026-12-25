"use client";

import { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { ADMIN_SUBNAV } from "@/lib/admin-ui";
import { KeyRound, RefreshCw, ShieldCheck, Unlock, UserX } from "lucide-react";

interface SecurityPayload {
  posture: {
    totalUsers: number;
    twoFaUsers: number;
    twoFactorAdoptionPct: number | null;
    verifiedUsers: number;
    lockedAccountsCount: number;
    activeSessionsCount: number;
    activeApiTokensCount: number;
    failedLogins7d: number;
  };
  lockedUsers: Array<{ id: string; name: string; email: string; failedLoginCount: number; lockedUntil: string | null }>;
  activeSessions: Array<{
    id: string;
    ipAddress: string | null;
    lastRefreshedAt: string;
    user: { id: string; name: string; email: string; role: string };
  }>;
  activeTokens: Array<{
    id: string;
    name: string;
    prefix: string;
    scopes: string[];
    lastUsedAt: string | null;
    user: { name: string; email: string };
  }>;
  securityEvents: Array<{ id: string; event: string; email: string | null; ipAddress: string | null; createdAt: string }>;
}

export default function AdminSecurityPage() {
  const [data, setData] = useState<SecurityPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/security", { cache: "no-store" });
      const json = (await res.json()) as { success?: boolean; data?: SecurityPayload; error?: string };
      if (!res.ok || !json.success || !json.data) throw new Error(json.error ?? `HTTP ${res.status}`);
      setData(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load security posture");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const performAction = async (action: "revoke_session" | "revoke_token" | "unlock_user", id: string) => {
    setBusyId(id);
    setError("");
    try {
      const res = await fetch("/api/admin/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, id }),
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ModuleLayout
      title="Security Posture, Sessions & API Tokens"
      subtitle="Live 2FA adoption, locked accounts, active sessions & API token governance (secret hashes never exposed)"
      subnav={ADMIN_SUBNAV}
      actions={
        <button
          type="button"
          onClick={() => void load()}
          className="px-3.5 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      }
    >
      <div className="space-y-6">
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {data && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                <div className="text-xs text-slate-400">2FA Adoption</div>
                <div className="text-2xl font-bold text-emerald-400 mt-1 flex items-center gap-1.5">
                  <ShieldCheck className="w-5 h-5" />
                  {data.posture.twoFactorAdoptionPct === null ? "Unavailable" : `${data.posture.twoFactorAdoptionPct}%`}
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  {data.posture.twoFaUsers}/{data.posture.totalUsers} users enrolled
                </div>
              </div>
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                <div className="text-xs text-slate-400">Active Sessions</div>
                <div className="text-2xl font-bold text-white mt-1 font-mono">
                  {data.posture.activeSessionsCount}
                </div>
                <div className="text-[11px] text-slate-400 mt-1">Revocable JWT refresh sessions</div>
              </div>
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                <div className="text-xs text-slate-400">Active API Tokens</div>
                <div className="text-2xl font-bold text-white mt-1 font-mono">
                  {data.posture.activeApiTokensCount}
                </div>
                <div className="text-[11px] text-slate-400 mt-1">Scoped SHA-256 hashed secrets</div>
              </div>
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                <div className="text-xs text-slate-400">Failed Logins (7d) & Locks</div>
                <div className="text-2xl font-bold text-amber-400 mt-1 font-mono">
                  {data.posture.failedLogins7d} / {data.posture.lockedAccountsCount}
                </div>
                <div className="text-[11px] text-slate-400 mt-1">Brute-force lockouts</div>
              </div>
            </div>

            {data.lockedUsers.length > 0 && (
              <div className="rounded-2xl border border-amber-500/30 bg-amber-950/20 p-4 space-y-2">
                <h3 className="text-xs font-bold uppercase text-amber-300">Locked Accounts</h3>
                {data.lockedUsers.map((u) => (
                  <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-white font-mono">
                      {u.email} ({u.failedLoginCount} failures)
                    </span>
                    <button
                      type="button"
                      disabled={busyId === u.id}
                      onClick={() => void performAction("unlock_user", u.id)}
                      className="px-3 py-1 rounded-lg bg-amber-500/20 text-amber-200 font-semibold flex items-center gap-1"
                    >
                      <Unlock className="w-3 h-3" /> Unlock
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 space-y-3">
                <h3 className="text-sm font-bold text-white">Active User Sessions</h3>
                {data.activeSessions.length === 0 ? (
                  <p className="text-xs text-slate-400">No active sessions.</p>
                ) : (
                  <div className="space-y-2">
                    {data.activeSessions.map((s) => (
                      <div key={s.id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-950/60 border border-slate-800 px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-white truncate">{s.user.email}</p>
                          <p className="text-[11px] text-slate-400 font-mono">
                            {s.ipAddress ?? "unknown"} · {new Date(s.lastRefreshedAt).toLocaleString()}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyId === s.id}
                          onClick={() => void performAction("revoke_session", s.id)}
                          className="shrink-0 px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-300 font-semibold flex items-center gap-1"
                        >
                          <UserX className="w-3 h-3" /> Revoke
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 space-y-3">
                <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-indigo-400" /> Active API Tokens (Prefixes Only)
                </h3>
                {data.activeTokens.length === 0 ? (
                  <p className="text-xs text-slate-400">No active API tokens issued.</p>
                ) : (
                  <div className="space-y-2">
                    {data.activeTokens.map((t) => (
                      <div key={t.id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-950/60 border border-slate-800 px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-white truncate">
                            {t.name} <span className="font-mono text-indigo-300">({t.prefix}…)</span>
                          </p>
                          <p className="text-[11px] text-slate-400 font-mono truncate">
                            {t.user.email} · {t.scopes.join(", ")}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyId === t.id}
                          onClick={() => void performAction("revoke_token", t.id)}
                          className="shrink-0 px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-300 font-semibold"
                        >
                          Revoke
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </ModuleLayout>
  );
}
