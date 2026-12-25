"use client";

import { useState, useMemo } from "react";
import { cn } from "@/lib/utils";

export interface Column<T> {
  key: keyof T | string;
  header: string;
  sortable?: boolean;
  render?: (item: T, index: number) => React.ReactNode;
  className?: string;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  keyExtractor: (item: T, index: number) => string | number;
  pageSize?: number;
  emptyMessage?: string;
  loading?: boolean;
  className?: string;
}

type SortDir = "asc" | "desc" | null;

export function DataTable<T extends Record<string, unknown>>({
  columns,
  data,
  keyExtractor,
  pageSize = 10,
  emptyMessage = "No data available.",
  loading = false,
  className,
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>(null);
  const [page, setPage] = useState(1);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : d === "desc" ? null : "asc"));
      if (sortDir === "desc") setSortKey(null);
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
    setPage(1);
  };

  const sorted = useMemo(() => {
    if (!sortKey || !sortDir) return data;
    return [...data].sort((a, b) => {
      const av = a[sortKey] ?? "";
      const bv = b[sortKey] ?? "";
      const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true });
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [data, sortKey, sortDir]);

  const totalPages = Math.ceil(sorted.length / pageSize);
  const paginated = sorted.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div
      className={cn(
        "rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs dark:border-white/[0.07] dark:bg-dark-900/65 dark:shadow-none",
        className,
      )}
    >
      {/* Desktop / Tablet Table View */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 dark:border-white/[0.06] text-left bg-slate-50/70 dark:bg-white/[0.02]">
              {columns.map((col) => (
                <th
                  key={String(col.key)}
                  className={cn(
                    "px-5 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-dark-300",
                    col.sortable && "cursor-pointer select-none hover:text-slate-900 dark:hover:text-white transition-colors",
                    col.className,
                  )}
                  onClick={col.sortable ? () => handleSort(String(col.key)) : undefined}
                >
                  <span className="flex items-center gap-1.5">
                    {col.header}
                    {col.sortable && (
                      <span className="text-slate-400 dark:text-dark-500">
                        {sortKey === col.key ? (sortDir === "asc" ? "↑" : "↓") : "↕"}
                      </span>
                    )}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={columns.length} className="px-5 py-12 text-center">
                  <div className="flex justify-center">
                    <div className="h-6 w-6 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
                  </div>
                </td>
              </tr>
            ) : paginated.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-5 py-12 text-center text-sm text-slate-500 dark:text-dark-400">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              paginated.map((item, idx) => (
                <tr
                  key={keyExtractor(item, idx)}
                  className="border-b border-slate-100 dark:border-white/[0.04] transition-colors hover:bg-slate-50/70 dark:hover:bg-white/[0.02] last:border-0"
                >
                  {columns.map((col) => (
                    <td key={String(col.key)} className={cn("px-5 py-3.5 text-slate-800 dark:text-dark-100", col.className)}>
                      {col.render ? col.render(item, idx) : String(item[col.key as keyof T] ?? "")}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Responsive Card View (< md) */}
      <div className="md:hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
        {loading ? (
          <div className="px-4 py-10 flex justify-center">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
          </div>
        ) : paginated.length === 0 ? (
          <p className="px-4 py-10 text-center text-xs sm:text-sm text-slate-500 dark:text-dark-400">
            {emptyMessage}
          </p>
        ) : (
          paginated.map((item, idx) => (
            <div key={keyExtractor(item, idx)} className="p-4 space-y-2.5">
              {columns.map((col) => (
                <div key={String(col.key)} className="flex items-start justify-between gap-3 text-xs">
                  <span className="shrink-0 font-semibold uppercase tracking-wide text-slate-400 dark:text-dark-400">
                    {col.header}
                  </span>
                  <div className="min-w-0 text-right text-slate-800 dark:text-dark-100 break-words">
                    {col.render ? col.render(item, idx) : String(item[col.key as keyof T] ?? "")}
                  </div>
                </div>
              ))}
            </div>
          ))
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 dark:border-white/[0.06] px-4 sm:px-5 py-3">
          <p className="text-xs text-slate-500 dark:text-dark-400">
            Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, sorted.length)} of {sorted.length}
          </p>
          <div className="flex items-center gap-1">
            <PaginationBtn disabled={page === 1} onClick={() => setPage(1)}>«</PaginationBtn>
            <PaginationBtn disabled={page === 1} onClick={() => setPage((p) => p - 1)}>‹</PaginationBtn>
            {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
              const p = Math.max(1, Math.min(page - 2, totalPages - 4)) + i;
              return (
                <PaginationBtn key={p} active={p === page} onClick={() => setPage(p)}>
                  {p}
                </PaginationBtn>
              );
            })}
            <PaginationBtn disabled={page === totalPages} onClick={() => setPage((p) => p + 1)}>›</PaginationBtn>
            <PaginationBtn disabled={page === totalPages} onClick={() => setPage(totalPages)}>»</PaginationBtn>
          </div>
        </div>
      )}
    </div>
  );
}

function PaginationBtn({
  children,
  active,
  disabled,
  onClick,
}: {
  children: React.ReactNode;
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex h-7 min-w-7 items-center justify-center rounded-lg px-2 text-xs font-medium transition-colors",
        active
          ? "bg-brand-600 text-white"
          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-dark-300 dark:hover:bg-white/5 dark:hover:text-white disabled:opacity-30 disabled:cursor-not-allowed",
      )}
    >
      {children}
    </button>
  );
}
