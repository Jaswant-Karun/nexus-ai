"use client";

import { useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeftIcon, ZapIcon } from "@/components/ui/Icons";

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const tokenFromUrl = searchParams.get("token") ?? "";
  const emailFromUrl = searchParams.get("email") ?? "";

  const [token, setToken] = useState(tokenFromUrl);
  const [resendEmail, setResendEmail] = useState(emailFromUrl);
  const [status, setStatus] = useState<"idle" | "verifying" | "verified" | "error">(
    tokenFromUrl ? "verifying" : "idle",
  );
  const [message, setMessage] = useState("");
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState("");
  const [resendError, setResendError] = useState("");

  useEffect(() => {
    if (!tokenFromUrl) return;
    let cancelled = false;
    setStatus("verifying");
    fetch("/api/auth/verify-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: tokenFromUrl }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({})) as { success?: boolean; error?: string; message?: string; email?: string };
        if (cancelled) return;
        if (res.ok && data.success) {
          setStatus("verified");
          setMessage(data.message ?? "Your email address has been verified.");
          if (data.email) setResendEmail(data.email);
        } else {
          setStatus("error");
          setMessage(data.error ?? "Invalid or expired verification token.");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStatus("error");
          setMessage("Network error while verifying email.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tokenFromUrl]);

  const handleManualVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return;
    setStatus("verifying");
    setMessage("");
    try {
      const res = await fetch("/api/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.trim() }),
      });
      const data = await res.json().catch(() => ({})) as { success?: boolean; error?: string; message?: string };
      if (res.ok && data.success) {
        setStatus("verified");
        setMessage(data.message ?? "Your email address has been verified.");
      } else {
        setStatus("error");
        setMessage(data.error ?? "Invalid or expired verification token.");
      }
    } catch {
      setStatus("error");
      setMessage("Network error while verifying email.");
    }
  };

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    setResendError("");
    setResendMessage("");
    if (!resendEmail.trim()) {
      setResendError("Please enter your account email address.");
      return;
    }
    setResending(true);
    try {
      const res = await fetch("/api/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resend", email: resendEmail.trim() }),
      });
      const data = await res.json().catch(() => ({})) as { success?: boolean; error?: string; message?: string };
      if (!res.ok || !data.success) {
        setResendError(data.error ?? "Failed to dispatch verification email.");
        return;
      }
      setResendMessage(data.message ?? "If an unverified account matches, a new link was sent.");
    } catch {
      setResendError("Network error while requesting verification email.");
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="glass-dark rounded-2xl border border-white/[0.06] p-6 sm:p-8 text-left space-y-6">
      <div className="text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-500/10 text-2xl">
          {status === "verified" ? "✓" : "✉️"}
        </div>
        <h1 className="mt-4 text-xl font-bold text-white">
          {status === "verified" ? "Email verified" : "Verify your email"}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-dark-300">
          {status === "verifying" && "Validating your verification token…"}
          {status === "verified" && (message || "Your email has been verified. You can continue using NEXUS AI.")}
          {status === "idle" && "Check your inbox for a verification link, paste your token below, or request a new link."}
          {status === "error" && (message || "The verification link is invalid or expired.")}
        </p>
      </div>

      {status === "error" && message && (
        <div role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-2.5 text-xs text-red-400">
          {message}
        </div>
      )}

      {status === "verified" ? (
        <div className="text-center">
          <Link
            href="/dashboard"
            className="inline-flex items-center justify-center rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-500 transition-colors"
          >
            Continue to Dashboard
          </Link>
        </div>
      ) : (
        <div className="space-y-5">
          {!tokenFromUrl && (
            <form onSubmit={handleManualVerify} className="space-y-3">
              <label className="block text-xs font-medium text-dark-200">
                Verification token
                <input
                  type="text"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="nx_ev_..."
                  className="mt-1.5 w-full rounded-xl border border-white/10 bg-dark-800/80 px-4 py-2.5 text-sm text-white placeholder:text-dark-500 focus:border-brand-500/60 focus:outline-none"
                />
              </label>
              <button
                type="submit"
                disabled={status === "verifying" || !token.trim()}
                className="w-full rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-500 disabled:opacity-50 transition-colors"
              >
                Verify token
              </button>
            </form>
          )}

          <div className="border-t border-white/[0.08] pt-4">
            <p className="text-xs font-semibold text-dark-200 mb-2">Resend verification email</p>
            <form onSubmit={handleResend} className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                value={resendEmail}
                onChange={(e) => setResendEmail(e.target.value)}
                placeholder="you@company.com"
                disabled={resending}
                className="flex-1 rounded-xl border border-white/10 bg-dark-800/80 px-3.5 py-2 text-sm text-white placeholder:text-dark-500 focus:border-brand-500/60 focus:outline-none disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={resending}
                className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-50 transition-colors shrink-0"
              >
                {resending ? "Sending…" : "Resend link"}
              </button>
            </form>
            {resendError && <p className="mt-2 text-xs text-red-400">{resendError}</p>}
            {resendMessage && <p className="mt-2 text-xs text-emerald-400">{resendMessage}</p>}
          </div>
        </div>
      )}

      <div className="text-center pt-1">
        <Link href="/login" className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-400 hover:text-brand-300">
          <ArrowLeftIcon size={14} /> Back to sign in
        </Link>
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <div className="min-h-screen bg-dark-950 flex items-center justify-center p-4">
      <div className="pointer-events-none fixed inset-0 bg-hero-gradient" />
      <div className="relative w-full max-w-md text-center">
        <div className="mb-8 flex flex-col items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-600 shadow-xl shadow-brand-600/40">
            <ZapIcon size={22} className="text-white" />
          </div>
          <p className="text-2xl font-extrabold tracking-tight">
            <span className="text-white">NEXUS</span>
            <span className="text-brand-400"> AI</span>
          </p>
        </div>
        <Suspense fallback={<div className="glass-dark rounded-2xl p-8 text-sm text-dark-400">Checking verification status…</div>}>
          <VerifyEmailContent />
        </Suspense>
      </div>
    </div>
  );
}
