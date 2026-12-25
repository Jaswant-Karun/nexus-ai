import { cn } from "@/lib/utils";

type Status = "active" | "paused" | "error" | "pending" | "success" | "inactive";

interface StatusBadgeProps {
  status: Status;
  label?: string;
  dot?: boolean;
  className?: string;
}

const statusStyles: Record<Status, string> = {
  active:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20",
  success:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20",
  paused:
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20",
  pending:
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20",
  error:
    "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20",
  inactive:
    "bg-slate-100 text-slate-600 border-slate-200 dark:bg-dark-700/60 dark:text-dark-300 dark:border-dark-600/40",
};

const dotStyles: Record<Status, string> = {
  active: "bg-emerald-500 dark:bg-emerald-400",
  success: "bg-emerald-500 dark:bg-emerald-400",
  paused: "bg-amber-500 dark:bg-amber-400",
  pending: "bg-amber-500 dark:bg-amber-400",
  error: "bg-rose-500 dark:bg-rose-400",
  inactive: "bg-slate-400 dark:bg-dark-400",
};

export function StatusBadge({ status, label, dot = true, className }: StatusBadgeProps) {
  const display = label ?? status.charAt(0).toUpperCase() + status.slice(1);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap",
        statusStyles[status],
        className,
      )}
    >
      {dot && <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", dotStyles[status])} />}
      {display}
    </span>
  );
}
