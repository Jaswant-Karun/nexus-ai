"use client";

import React, { useState } from "react";
import { Check, Copy, RotateCcw, ThumbsDown, ThumbsUp } from "lucide-react";
import { cn } from "@/lib/utils";

interface MessageActionsProps {
  content: string;
  feedback?: number | null;
  canRetry?: boolean;
  disabled?: boolean;
  onFeedback?: (rating: 1 | -1) => void;
  onRetry?: () => void;
}

export function MessageActions({
  content,
  feedback = null,
  canRetry = false,
  disabled = false,
  onFeedback,
  onRetry,
}: MessageActionsProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5 px-1 pt-1">
      <button
        type="button"
        onClick={() => void handleCopy()}
        title="Copy response"
        className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-[11px] text-slate-300 transition hover:bg-white/10 hover:text-white"
      >
        {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
        <span>{copied ? "Copied" : "Copy"}</span>
      </button>

      {onFeedback && (
        <>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onFeedback(1)}
            title="Helpful response"
            className={cn(
              "inline-flex min-h-[28px] items-center gap-1 rounded-lg border px-2 py-1 text-[11px] transition disabled:opacity-50",
              feedback === 1
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-white/10 bg-white/[0.03] text-slate-400 hover:bg-white/10 hover:text-white",
            )}
          >
            <ThumbsUp className="h-3 w-3" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onFeedback(-1)}
            title="Needs improvement"
            className={cn(
              "inline-flex min-h-[28px] items-center gap-1 rounded-lg border px-2 py-1 text-[11px] transition disabled:opacity-50",
              feedback === -1
                ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                : "border-white/10 bg-white/[0.03] text-slate-400 hover:bg-white/10 hover:text-white",
            )}
          >
            <ThumbsDown className="h-3 w-3" />
          </button>
        </>
      )}

      {canRetry && onRetry && (
        <button
          type="button"
          disabled={disabled}
          onClick={onRetry}
          title="Retry response"
          className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-[11px] text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
        >
          <RotateCcw className="h-3 w-3" />
          <span>Retry</span>
        </button>
      )}
    </div>
  );
}
