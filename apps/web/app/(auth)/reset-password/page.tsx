"use client";

import { useState, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeftIcon, ZapIcon } from "@/components/ui/Icons";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const initialToken = searchParams.get("token") ?? "";

  const [token, setToken] = useState(initialToken);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");

    if (!token.trim()) {
      setError("A valid password reset token is required.");
      return;
    }

    if (password.length < 8) {
      setError("Your password must be at least 8 characters.");
      return;
    }

    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.trim(), password }),
      });
      const data = await res.json().catch(() => ({})) as { success?: boolean; error?: string };
      if (!res.ok || !data.success) {
        setError(data.error ?? "Failed to update password. The link may have expired.");
        return;
      }
      setSaved(true);
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="glass-dark rounded-2xl border border-white/[0.06] p-6 sm:p-8">
      {saved ? (
        <div className="text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400 text-2xl">
            ✓
          </div>
          <h1 className="text-xl font-bold text-white">Password updated</h1>
          <p className="text-sm text-dark-300">
            Your password has been changed and all previous sessions have been revoked.
          </p>
          <Link
            href="/login"
            className="inline-flex items-center justify-center rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-500 transition-colors"
          >
            Go to sign in
          </Link>
        </div>
      ) : (
        <>
          <div className="mb-6 text-center">
            <h1 className="text-xl font-bold text-white">Create a new password</h1>
            <p className="mt-1.5 text-sm text-dark-300">
              Choose a strong password for your NEXUS AI account.
            </p>
          </div>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {!initialToken && (
              <label className="block space-y-1.5 text-xs font-medium text-dark-200">
                Reset token
                <input
                  type="text"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste the reset token from your email"
                  disabled={loading}
                  className="w-full rounded-xl border border-white/10 bg-dark-800/80 px-4 py-2.5 text-sm text-white placeholder:text-dark-500 focus:border-brand-500/60 focus:outline-none focus:ring-1 focus:ring-brand-500/30 disabled:opacity-50"
                />
              </label>
            )}
            <label className="block space-y-1.5 text-xs font-medium text-dark-200">
              New password
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={loading}
                className="w-full rounded-xl border border-white/10 bg-dark-800/80 px-4 py-2.5 text-sm text-white focus:border-brand-500/60 focus:outline-none focus:ring-1 focus:ring-brand-500/30 disabled:opacity-50"
              />
            </label>
            <label className="block space-y-1.5 text-xs font-medium text-dark-200">
              Confirm password
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                disabled={loading}
                className="w-full rounded-xl border border-white/10 bg-dark-800/80 px-4 py-2.5 text-sm text-white focus:border-brand-500/60 focus:outline-none focus:ring-1 focus:ring-brand-500/30 disabled:opacity-50"
              />
            </label>
            {error && (
              <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-2.5 text-xs text-red-400">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-brand-600/30 transition hover:bg-brand-500 disabled:opacity-60"
            >
              {loading ? "Updating password…" : "Update password"}
            </button>
          </form>
          <Link href="/login" className="mt-5 flex items-center justify-center gap-1.5 text-xs text-dark-400 hover:text-white">
            <ArrowLeftIcon size={12} /> Back to sign in
          </Link>
        </>
      )}
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="min-h-screen bg-dark-950 flex items-center justify-center p-4">
      <div className="pointer-events-none fixed inset-0 bg-hero-gradient" />
      <div className="relative w-full max-w-md">
        <div className="mb-8 flex flex-col items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-600 shadow-xl shadow-brand-600/40">
            <ZapIcon size={22} className="text-white" />
          </div>
          <p className="text-2xl font-extrabold tracking-tight">
            <span className="text-white">NEXUS</span>
            <span className="text-brand-400"> AI</span>
          </p>
        </div>
        <Suspense fallback={<div className="glass-dark rounded-2xl p-8 text-center text-sm text-dark-400">Loading reset form…</div>}>
          <ResetPasswordForm />
        </Suspense>
      </div>
    </div>
  );
}
