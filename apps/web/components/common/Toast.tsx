"use client";

import React, { createContext, useCallback, useContext, useState } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type ToastVariant = "success" | "error" | "info";

interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  pushToast: (opts: { title: string; description?: string; variant?: ToastVariant }) => void;
}

const ToastContext = createContext<ToastContextValue>({
  pushToast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (opts: { title: string; description?: string; variant?: ToastVariant }) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const item: ToastItem = {
        id,
        title: opts.title,
        description: opts.description,
        variant: opts.variant ?? "info",
      };
      setToasts((prev) => [...prev.slice(-3), item]);
      setTimeout(() => removeToast(id), 4200);
    },
    [removeToast],
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={cn(
              "pointer-events-auto flex items-start gap-2.5 rounded-2xl border px-4 py-3 shadow-lg backdrop-blur-md transition-all",
              t.variant === "success" &&
                "border-emerald-200 bg-white/95 text-slate-900 dark:border-emerald-500/30 dark:bg-dark-900/95 dark:text-white",
              t.variant === "error" &&
                "border-rose-200 bg-white/95 text-slate-900 dark:border-rose-500/30 dark:bg-dark-900/95 dark:text-white",
              t.variant === "info" &&
                "border-slate-200 bg-white/95 text-slate-900 dark:border-white/10 dark:bg-dark-900/95 dark:text-white",
            )}
          >
            {t.variant === "success" && (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-500" />
            )}
            {t.variant === "error" && (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-500" />
            )}
            {t.variant === "info" && (
              <Info className="h-4 w-4 shrink-0 mt-0.5 text-brand-500" />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold">{t.title}</p>
              {t.description && (
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-dark-300 break-words">
                  {t.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => removeToast(t.id)}
              aria-label="Dismiss notification"
              className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
