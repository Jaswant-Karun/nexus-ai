"use client";

import React, { useState, useRef, useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ShieldCheck, ArrowRight, RefreshCw, KeyRound } from "lucide-react";
import { ZapIcon } from "@/components/ui/Icons";

function TwoFactorContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [digits, setDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [challengeToken, setChallengeToken] = useState("");
  const [redirectTo, setRedirectTo] = useState("/dashboard");
  const [emailHint, setEmailHint] = useState("");
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    const queryChallenge = searchParams.get("challenge") ?? "";
    const storedChallenge =
      typeof window !== "undefined" ? sessionStorage.getItem("nexus_2fa_challenge") ?? "" : "";
    const storedRedirect =
      typeof window !== "undefined" ? sessionStorage.getItem("nexus_2fa_redirect") ?? "/dashboard" : "/dashboard";
    const storedEmail =
      typeof window !== "undefined" ? sessionStorage.getItem("nexus_2fa_email") ?? "" : "";

    setChallengeToken(queryChallenge || storedChallenge);
    setRedirectTo(storedRedirect || "/dashboard");
    setEmailHint(storedEmail);
  }, [searchParams]);

  const handleChange = (index: number, value: string) => {
    if (!/^\d*$/.test(value)) return;
    const newDigits = [...digits];
    newDigits[index] = value.slice(-1);
    setDigits(newDigits);

    if (value && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").trim().slice(0, 6);
    if (/^\d+$/.test(pasted)) {
      const newDigits = pasted.split("").concat(Array(6 - pasted.length).fill("")).slice(0, 6);
      setDigits(newDigits);
      inputRefs.current[Math.min(pasted.length, 5)]?.focus();
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = digits.join("");
    if (code.length < 6) {
      setError("Please enter the complete 6-digit verification code.");
      return;
    }

    setLoading(true);
    setError("");
    setInfo("");

    try {
      const payload: Record<string, unknown> = { code };
      if (challengeToken) {
        payload.challengeToken = challengeToken;
      } else {
        payload.enableTwoFactor = true;
      }

      const res = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({})) as { success?: boolean; error?: string };
      if (!res.ok || !data.success) {
        setError(data.error ?? "Invalid or expired verification code.");
        return;
      }

      if (typeof window !== "undefined") {
        sessionStorage.removeItem("nexus_2fa_challenge");
        sessionStorage.removeItem("nexus_2fa_redirect");
        sessionStorage.removeItem("nexus_2fa_email");
      }
      if (/^https?:\/\//i.test(redirectTo)) {
        window.location.assign(redirectTo);
      } else {
        router.replace(redirectTo);
      }
    } catch {
      setError("Network error while verifying OTP code.");
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setError("");
    setInfo("");
    setResending(true);
    try {
      const res = await fetch("/api/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(challengeToken ? { challengeToken } : {}),
      });
      const data = await res.json().catch(() => ({})) as { success?: boolean; error?: string; message?: string };
      if (!res.ok || !data.success) {
        setError(data.error ?? "Could not send a new verification code.");
        return;
      }
      setInfo(data.message ?? "A fresh 6-digit OTP code has been sent to your email.");
    } catch {
      setError("Network error while requesting a new OTP code.");
    } finally {
      setResending(false);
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
        <h1 className="text-2xl font-bold text-white mb-2">Two-Factor Authentication</h1>
        <p className="text-sm text-slate-400">
          {emailHint
            ? `Enter the 6-digit code sent to ${emailHint}. It expires in 10 minutes.`
            : "Enter the 6-digit verification code sent to your account email."}
        </p>
      </div>

      <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-6 sm:p-8 shadow-2xl backdrop-blur-xl">
        {error && (
          <div role="alert" className="mb-5 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-medium">
            {error}
          </div>
        )}
        {info && (
          <div className="mb-5 p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-medium">
            {info}
          </div>
        )}

        <form onSubmit={handleVerify} className="space-y-6">
          <div className="flex justify-between gap-1.5 sm:gap-2" onPaste={handlePaste}>
            {digits.map((digit, idx) => (
              <input
                key={idx}
                ref={(el) => {
                  inputRefs.current[idx] = el;
                }}
                type="text"
                inputMode="numeric"
                maxLength={1}
                aria-label={`OTP digit ${idx + 1}`}
                value={digit}
                onChange={(e) => handleChange(idx, e.target.value)}
                onKeyDown={(e) => handleKeyDown(idx, e)}
                className="w-10 h-12 sm:w-12 sm:h-14 text-center text-lg sm:text-xl font-mono font-bold bg-slate-950 border border-slate-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 rounded-xl text-white outline-none transition-all"
                autoFocus={idx === 0}
                disabled={loading}
              />
            ))}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm transition-all shadow-lg shadow-indigo-600/25 flex items-center justify-center gap-2"
          >
            {loading ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" /> Verifying Security Code…
              </>
            ) : (
              <>
                Verify &amp; Proceed <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          <div className="pt-4 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
            <Link href="/login" className="hover:text-slate-200 transition-colors">
              Back to Login
            </Link>
            <button
              type="button"
              onClick={handleResend}
              disabled={resending}
              className="text-indigo-400 hover:text-indigo-300 transition-colors flex items-center gap-1 disabled:opacity-50"
            >
              <KeyRound className="w-3.5 h-3.5" /> {resending ? "Sending…" : "Resend OTP Code"}
            </button>
          </div>
        </form>
      </div>

      <div className="mt-8 text-center text-xs text-slate-500 flex items-center justify-center gap-1.5">
        <ShieldCheck className="w-4 h-4 text-emerald-500" />
        Time-limited single-use verification with attempt rate limiting
      </div>
    </div>
  );
}

export default function TwoFactorAuthPage() {
  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 selection:bg-indigo-500/30 selection:text-indigo-200">
      <Suspense fallback={<div className="text-slate-400 text-sm">Loading two-factor verification…</div>}>
        <TwoFactorContent />
      </Suspense>
    </div>
  );
}
