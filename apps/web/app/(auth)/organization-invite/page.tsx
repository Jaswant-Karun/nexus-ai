"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Shield, Send, CheckCircle2, ArrowLeft, Trash2 } from "lucide-react";
import { ZapIcon } from "@/components/ui/Icons";

interface InvitationRow {
  id: string;
  email: string;
  role: string;
  department: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
}

export default function OrganizationInvitePage() {
  const [emails, setEmails] = useState("");
  const [role, setRole] = useState<"ADMIN" | "MEMBER" | "GUEST">("MEMBER");
  const [department, setDepartment] = useState("Engineering");
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [invitations, setInvitations] = useState<InvitationRow[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  const loadInvitations = async () => {
    setLoadingList(true);
    try {
      const res = await fetch("/api/org/invitations", { credentials: "include" });
      if (res.ok) {
        const data = await res.json() as { success?: boolean; invitations?: InvitationRow[] };
        if (data.success && Array.isArray(data.invitations)) {
          setInvitations(data.invitations);
        }
      }
    } catch {
      // ignore initial list failure if unauthenticated
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    loadInvitations();
  }, []);

  const handleSendInvites = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const parsedEmails = emails
      .split(/[\s,;]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (parsedEmails.length === 0) {
      setError("Enter at least one valid colleague email address.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/org/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ emails: parsedEmails, role, department }),
      });
      const data = await res.json().catch(() => ({})) as { success?: boolean; error?: string };
      if (!res.ok || !data.success) {
        setError(data.error ?? "Failed to send invitations.");
        return;
      }
      setSubmitted(true);
      await loadInvitations();
    } catch {
      setError("Network error while dispatching invitations.");
    } finally {
      setLoading(false);
    }
  };

  const handleRevoke = async (id: string) => {
    try {
      const res = await fetch(`/api/org/invitations?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        await loadInvitations();
      }
    } catch {
      // ignore network error
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 selection:bg-indigo-500/30 selection:text-indigo-200">
      <div className="w-full max-w-lg space-y-6">
        <div className="text-center">
          <Link href="/dashboard" className="inline-flex items-center gap-2 mb-4">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center shadow-lg shadow-indigo-500/25">
              <ZapIcon className="w-5 h-5 text-white" />
            </div>
            <span className="text-xl font-bold tracking-tight text-white">NEXUS AI</span>
          </Link>
          <h1 className="text-2xl font-bold text-white mb-2">Invite Organization Members</h1>
          <p className="text-sm text-slate-400">
            Invite teammates into your NEXUS AI organization with role-based permissions.
          </p>
        </div>

        <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-6 sm:p-8 shadow-2xl backdrop-blur-xl">
          {submitted ? (
            <div className="text-center py-6">
              <div className="w-12 h-12 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto mb-4 border border-emerald-500/30">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-bold text-white mb-2">Invitations Sent!</h2>
              <p className="text-xs sm:text-sm text-slate-400 mb-6">
                Single-use invitation emails have been dispatched.
              </p>
              <div className="flex flex-wrap gap-3 justify-center">
                <button
                  onClick={() => {
                    setSubmitted(false);
                    setEmails("");
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-all"
                >
                  Invite More
                </button>
                <Link
                  href="/dashboard"
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-all shadow-md shadow-indigo-600/30"
                >
                  Return to Dashboard
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSendInvites} className="space-y-5">
              <div>
                <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                  Colleague Email Addresses (comma or line separated)
                </label>
                <textarea
                  required
                  rows={3}
                  value={emails}
                  onChange={(e) => setEmails(e.target.value)}
                  placeholder="alex@company.com, devin@company.com"
                  className="w-full px-4 py-3 bg-slate-950 border border-slate-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 rounded-xl text-xs sm:text-sm text-white placeholder-slate-500 outline-none transition-all resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                    Default Role
                  </label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as "ADMIN" | "MEMBER" | "GUEST")}
                    className="w-full px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white focus:border-indigo-500 outline-none"
                  >
                    <option value="ADMIN">ADMIN (Full organization control)</option>
                    <option value="MEMBER">MEMBER (Agents, chat &amp; workflows)</option>
                    <option value="GUEST">GUEST (Limited read access)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                    Department
                  </label>
                  <select
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white focus:border-indigo-500 outline-none"
                  >
                    <option value="Engineering">Engineering</option>
                    <option value="Data Science">Data Science</option>
                    <option value="Product">Product</option>
                    <option value="Security">Security &amp; Operations</option>
                  </select>
                </div>
              </div>

              {error && (
                <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs">
                  {error}
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-xs flex items-start gap-2.5">
                <Shield className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>Admin privileges required. Each invite link uses an expiring SHA-256 hashed token.</span>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm transition-all shadow-lg shadow-indigo-600/25 flex items-center justify-center gap-2"
              >
                <Send className="w-4 h-4" />
                {loading ? "Sending Invitations…" : "Send Workspace Invitations"}
              </button>

              <div className="pt-2 text-center">
                <Link href="/dashboard" className="text-xs text-slate-400 hover:text-slate-200 inline-flex items-center gap-1">
                  <ArrowLeft className="w-3.5 h-3.5" /> Return to Dashboard
                </Link>
              </div>
            </form>
          )}
        </div>

        {!loadingList && invitations.length > 0 && (
          <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Recent Organization Invitations
            </h2>
            <div className="divide-y divide-slate-800">
              {invitations.slice(0, 6).map((inv) => {
                const status = inv.revokedAt ? "Revoked" : inv.acceptedAt ? "Accepted" : "Pending";
                return (
                  <div key={inv.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="text-white font-medium truncate">{inv.email}</p>
                      <p className="text-slate-400">
                        {inv.role} • {status}
                      </p>
                    </div>
                    {status === "Pending" && (
                      <button
                        type="button"
                        onClick={() => handleRevoke(inv.id)}
                        className="text-rose-400 hover:text-rose-300 inline-flex items-center gap-1 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Revoke
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
