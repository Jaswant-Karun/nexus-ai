"use client";

import { useCallback, useEffect, useState } from "react";
import ModuleLayout from "@/components/layout/ModuleLayout";
import { ADMIN_SUBNAV } from "@/lib/admin-ui";
import { Lock, MailPlus, RefreshCw, Search, ShieldCheck, Unlock, UserX } from "lucide-react";

interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: string;
  emailVerifiedAt: string | null;
  twoFactorEnabled: boolean;
  failedLoginCount: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  organization: { id: string; name: string; plan: string };
  _count?: { sessions: number; apiTokens: number };
}

interface InvitationRow {
  id: string;
  email: string;
  role: string;
  department: string | null;
  expiresAt: string;
  createdAt: string;
}

interface RoleSpec {
  role: "ADMIN" | "MEMBER" | "GUEST" | "SYSTEM";
  description: string;
  immutable?: boolean;
  permissions: string[];
  userCount: number;
}

export default function AdminUsersPage() {
  const [tab, setTab] = useState<"users" | "rbac">("users");
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [invitations, setInvitations] = useState<InvitationRow[]>([]);
  const [roles, setRoles] = useState<RoleSpec[]>([]);
  const [allPerms, setAllPerms] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("MEMBER");
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (roleFilter !== "ALL") qs.set("role", roleFilter);

      const [usersRes, rolesRes] = await Promise.all([
        fetch(`/api/admin/users?${qs.toString()}`, { cache: "no-store" }),
        fetch("/api/admin/roles", { cache: "no-store" }),
      ]);
      const usersJson = (await usersRes.json()) as {
        success?: boolean;
        data?: AdminUser[];
        invitations?: InvitationRow[];
        error?: string;
      };
      if (!usersRes.ok || !usersJson.success) {
        throw new Error(usersJson.error ?? `HTTP ${usersRes.status}`);
      }
      setUsers(usersJson.data ?? []);
      setInvitations(usersJson.invitations ?? []);

      const rolesJson = (await rolesRes.json().catch(() => null)) as {
        success?: boolean;
        data?: { allPermissions: string[]; roles: RoleSpec[] };
      } | null;
      if (rolesRes.ok && rolesJson?.success && rolesJson.data) {
        setAllPerms(rolesJson.data.allPermissions);
        setRoles(rolesJson.data.roles);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load users");
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const updateUser = async (payload: {
    userId: string;
    role?: string;
    locked?: boolean;
    revokeSessions?: boolean;
  }) => {
    setBusyId(payload.userId);
    setNotice("");
    setError("");
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }
      setNotice("User updated and logged in security audit trail.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusyId(null);
    }
  };

  const sendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setBusyId("invite");
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/org/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emails: [inviteEmail.trim()], role: inviteRole }),
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error ?? `Invitation failed (HTTP ${res.status})`);
      }
      setInviteEmail("");
      setNotice("Organization invitation dispatched.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send invite");
    } finally {
      setBusyId(null);
    }
  };

  const toggleRolePermission = async (spec: RoleSpec, perm: string) => {
    if (spec.immutable) return;
    const has = spec.permissions.includes(perm);
    const nextPerms = has
      ? spec.permissions.filter((p) => p !== perm)
      : [...spec.permissions, perm];

    setBusyId(`role-${spec.role}`);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/roles", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: spec.role, permissions: nextPerms }),
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }
      setNotice(`Updated permissions for ${spec.role}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update permissions");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ModuleLayout
      title="Users, Roles & RBAC Matrix"
      subtitle="Manage user identities, roles, account locks, active session revocation, invitations & role permissions"
      subnav={ADMIN_SUBNAV}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-700 bg-slate-900 p-1">
            {[
              { id: "users", label: `Users (${users.length})` },
              { id: "rbac", label: "Roles & Permissions" },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as "users" | "rbac")}
                className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                  tab === item.id ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-white"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
            aria-label="Refresh"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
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

        {tab === "users" ? (
          <>
            {/* Search & Filters */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
              <div className="relative w-full sm:max-w-sm">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search name or email…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {["ALL", "ADMIN", "MEMBER", "GUEST"].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRoleFilter(r)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border ${
                      roleFilter === r
                        ? "bg-indigo-600 text-white border-indigo-500"
                        : "bg-slate-950 text-slate-400 border-slate-800"
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            {/* Invite Member Form */}
            <form
              onSubmit={sendInvite}
              className="flex flex-col sm:flex-row gap-2.5 p-4 rounded-2xl bg-slate-900/40 border border-slate-800"
            >
              <input
                type="email"
                required
                placeholder="Invite user email (requires SMTP/Resend env)…"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="flex-1 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500"
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
                className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white"
              >
                <option value="MEMBER">MEMBER</option>
                <option value="ADMIN">ADMIN</option>
                <option value="GUEST">GUEST</option>
              </select>
              <button
                type="submit"
                disabled={busyId === "invite"}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <MailPlus className="w-3.5 h-3.5" /> Send Invite
              </button>
            </form>

            {/* Desktop Table */}
            <div className="hidden md:block rounded-2xl border border-slate-800 bg-slate-900/40 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-900/80 text-slate-400 border-b border-slate-800 font-mono uppercase">
                  <tr>
                    <th className="px-5 py-3">User</th>
                    <th className="px-5 py-3">Role</th>
                    <th className="px-5 py-3">Security</th>
                    <th className="px-5 py-3">Sessions / Tokens</th>
                    <th className="px-5 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-slate-300">
                  {users.map((u) => {
                    const isLocked = Boolean(u.lockedUntil && new Date(u.lockedUntil) > new Date());
                    return (
                      <tr key={u.id} className="hover:bg-slate-800/30">
                        <td className="px-5 py-3.5">
                          <div className="font-bold text-white">{u.name}</div>
                          <div className="text-[11px] font-mono text-slate-400">{u.email}</div>
                        </td>
                        <td className="px-5 py-3.5">
                          <select
                            disabled={u.role === "SYSTEM" || busyId === u.id}
                            value={u.role}
                            onChange={(e) => void updateUser({ userId: u.id, role: e.target.value })}
                            aria-label={`Role for ${u.email}`}
                            className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                          >
                            <option value="ADMIN">ADMIN</option>
                            <option value="MEMBER">MEMBER</option>
                            <option value="GUEST">GUEST</option>
                            {u.role === "SYSTEM" && <option value="SYSTEM">SYSTEM</option>}
                          </select>
                        </td>
                        <td className="px-5 py-3.5 text-[11px] space-y-0.5">
                          <div>{u.emailVerifiedAt ? "Verified ✓" : "Unverified"} · {u.twoFactorEnabled ? "2FA On" : "2FA Off"}</div>
                          {isLocked && <div className="text-rose-400 font-semibold">LOCKED</div>}
                        </td>
                        <td className="px-5 py-3.5 font-mono text-[11px]">
                          {u._count?.sessions ?? 0} sessions · {u._count?.apiTokens ?? 0} tokens
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              disabled={busyId === u.id || u.role === "SYSTEM"}
                              onClick={() => void updateUser({ userId: u.id, locked: !isLocked })}
                              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] flex items-center gap-1 disabled:opacity-40"
                            >
                              {isLocked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                              {isLocked ? "Unlock" : "Lock"}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === u.id}
                              onClick={() => void updateUser({ userId: u.id, revokeSessions: true })}
                              className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/20 text-[11px] flex items-center gap-1 disabled:opacity-40"
                            >
                              <UserX className="w-3 h-3" /> Revoke Sessions
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked User Cards */}
            <div className="grid grid-cols-1 gap-3 md:hidden">
              {users.map((u) => {
                const isLocked = Boolean(u.lockedUntil && new Date(u.lockedUntil) > new Date());
                return (
                  <div
                    key={u.id}
                    className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{u.name}</p>
                        <p className="text-[11px] font-mono text-slate-400 truncate">{u.email}</p>
                      </div>
                      <select
                        disabled={u.role === "SYSTEM" || busyId === u.id}
                        value={u.role}
                        onChange={(e) => void updateUser({ userId: u.id, role: e.target.value })}
                        className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="ADMIN">ADMIN</option>
                        <option value="MEMBER">MEMBER</option>
                        <option value="GUEST">GUEST</option>
                      </select>
                    </div>
                    <div className="flex flex-wrap gap-2 text-[11px] text-slate-400">
                      <span>{u.emailVerifiedAt ? "Verified" : "Unverified"}</span>
                      <span>· {u.twoFactorEnabled ? "2FA On" : "2FA Off"}</span>
                      <span>· {u._count?.sessions ?? 0} sessions</span>
                      {isLocked && <span className="text-rose-400 font-bold">· LOCKED</span>}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void updateUser({ userId: u.id, locked: !isLocked })}
                        className="flex-1 py-1.5 rounded-lg bg-slate-800 text-slate-200 font-semibold"
                      >
                        {isLocked ? "Unlock" : "Lock"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void updateUser({ userId: u.id, revokeSessions: true })}
                        className="flex-1 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 font-semibold"
                      >
                        Revoke Sessions
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {invitations.length > 0 && (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4 space-y-2">
                <h3 className="text-xs font-bold uppercase text-slate-400">Pending Invitations ({invitations.length})</h3>
                {invitations.map((inv) => (
                  <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                    <span className="font-mono">{inv.email} ({inv.role})</span>
                    <span className="text-[11px] text-slate-500">Expires {new Date(inv.expiresAt).toLocaleDateString()}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          /* RBAC Role & Permission Matrix */
          <div className="space-y-4">
            {roles.map((spec) => (
              <div
                key={spec.role}
                className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-indigo-400" />
                      <h3 className="text-sm font-bold text-white">{spec.role}</h3>
                      <span className="text-[11px] font-mono text-slate-400">
                        {spec.userCount} user(s) · {spec.permissions.length} permissions
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">{spec.description}</p>
                  </div>
                  {spec.immutable && (
                    <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-[10px] text-slate-300">
                      Immutable
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {allPerms.map((perm) => {
                    const active = spec.permissions.includes(perm);
                    return (
                      <button
                        key={perm}
                        type="button"
                        disabled={spec.immutable || busyId === `role-${spec.role}`}
                        onClick={() => void toggleRolePermission(spec, perm)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-colors ${
                          active
                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                            : "border-slate-800 bg-slate-950 text-slate-500"
                        } disabled:opacity-60`}
                      >
                        {active ? "✓ " : "+ "}
                        {perm}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
