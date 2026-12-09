"use client";

import React, { useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Shield, ArrowRight, Building, UserCheck } from "lucide-react";
import { ZapIcon } from "@/components/ui/Icons";

function AcceptInviteContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialToken = searchParams.get("token") || "";
  const orgName = searchParams.get("org") || "Invited Organization";
  const inviter = searchParams.get("inviter") || "Organization Admin";
  const email = searchParams.get("email") || "";

  const [token, setToken] = useState(initialToken);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [needsRegistration, setNeedsRegistration] = useState(false);
  const [loading, setLoading] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState("");

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!token.trim()) {
      setError("Invitation token is required.");
      return;
    }
    if (needsRegistration && password.length < 8) {
      setError("Please set a password (minimum 8 characters) to create your account.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/org/invitations/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          token: token.trim(),
          name: name.trim() || undefined,
          password: password || undefined,
        }),
      });
      const data = await res.json().catch(() => ({})) as {
        success?: boolean;
        error?: string;
        needsRegistration?: boolean;
      };
      if (data.needsRegistration) {
        setNeedsRegistration(true);
        setError(data.error ?? "Create a password to complete your workspace account.");
        return;
      }
      if (!res.ok || !data.success) {
        setError(data.error ?? "Could not accept invitation. It may be invalid or expired.");
        return;
      }

      setAccepted(true);
      setTimeout(() => {
        router.replace("/dashboard");
      }, 900);
    } catch {
      setError("Network error while accepting invitation.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-md">
      <div className="text-center mb-8">
        <Link href="/" className="inline-flex items-center gap-2 mb-4">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center shadow-lg shadow-indigo-500/25">
            <ZapIcon className="w-5 h-5 text-white" />
          </div>
          <span className="text-xl font-bold tracking-tight text-white">NEXUS AI</span>
        </Link>
        <h1 className="text-2xl font-bold text-white mb-2">Join Workspace</h1>
        <p className="text-sm text-slate-400">
          Accept your organization invitation to collaborate in NEXUS AI.
        </p>
      </div>

      <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-6 sm:p-8 shadow-2xl backdrop-blur-xl">
        {accepted ? (
          <div className="text-center py-6">
            <div className="w-12 h-12 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto mb-4 border border-emerald-500/30">
              <CheckCircle2 className="w-6 h-6 animate-pulse" />
            </div>
            <h2 className="text-lg font-bold text-white mb-1">Invitation Accepted!</h2>
            <p className="text-xs text-slate-400 mb-4">Redirecting you to your workspace dashboard…</p>
          </div>
        ) : (
          <form onSubmit={handleAccept} className="space-y-5">
            {(orgName || email) && (
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <Building className="w-3.5 h-3.5 text-indigo-400" /> Organization
                  </span>
                  <span className="font-semibold text-white truncate">{orgName}</span>
                </div>
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5 text-emerald-400" /> Invited By
                  </span>
                  <span className="font-semibold text-slate-200 truncate">{inviter}</span>
                </div>
                {email && (
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="text-slate-400">Recipient</span>
                    <span className="font-mono text-slate-300 truncate">{email}</span>
                  </div>
                )}
              </div>
            )}

            {!initialToken && (
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Invitation Token
                <input
                  type="text"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="nx_inv_..."
                  className="mt-2 w-full px-4 py-2.5 bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-xl text-sm text-white outline-none"
                />
              </label>
            )}

            {needsRegistration && (
              <div className="space-y-3">
                <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
                  Full Name
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your full name"
                    className="mt-1.5 w-full px-4 py-2.5 bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-xl text-sm text-white outline-none"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
                  Create Password (min 8 characters)
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="mt-1.5 w-full px-4 py-2.5 bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-xl text-sm text-white outline-none"
                  />
                </label>
              </div>
            )}

            {error && (
              <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs">
                {error}
              </div>
            )}

            <div className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-xs flex items-start gap-2.5">
              <Shield className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>Accepting verifies your invitation token and signs you into the invited organization.</span>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm transition-all shadow-lg shadow-indigo-600/25 flex items-center justify-center gap-2"
            >
              {loading ? "Joining Organization…" : "Accept & Join Workspace"}
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>

            <div className="text-center">
              <Link href="/login" className="text-xs text-slate-400 hover:text-slate-200">
                Decline or sign in with another account
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default function AcceptInvitePage() {
  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 selection:bg-indigo-500/30 selection:text-indigo-200">
      <Suspense fallback={<div className="text-slate-400 text-sm">Loading invitation details...</div>}>
        <AcceptInviteContent />
      </Suspense>
    </div>
  );
}
