'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  downloadReportExport,
  listReports,
  updateReport,
  type ReportSummary,
} from '@/services/project-report.service';
import { ArrowUpRight, Download, RefreshCw, RotateCcw, Search } from 'lucide-react';

const reportsSubnav = [
  { label: 'All Reports', href: '/reports' },
  { label: 'Create Report', href: '/reports/create' },
  { label: 'Export Engine', href: '/reports/export' },
  { label: 'Archive History', href: '/reports/history' },
];

export default function ReportsHistoryPage() {
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const loadArchived = useCallback(async () => {
    setLoading(true);
    try {
      setReports(await listReports({ archived: true, q: search.trim() || undefined }));
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const t = setTimeout(() => void loadArchived(), 180);
    return () => clearTimeout(t);
  }, [loadArchived]);

  const handleRestore = async (id: string) => {
    await updateReport(id, { status: 'PUBLISHED', changelog: 'Restored from archive' });
    await loadArchived();
  };

  return (
    <ModuleLayout
      title="Archived Reports & History"
      subtitle="Persisted archived deliverables ready for inspection, PDF export, or restoration."
      subnav={reportsSubnav}
    >
      <div className="space-y-5">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search archived reports..."
            className="w-full pl-9 pr-4 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs sm:text-sm text-white"
          />
        </div>

        {loading && reports.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">
            <RefreshCw className="w-4 h-4 animate-spin inline mr-2" /> Loading archived reports...
          </div>
        ) : reports.length === 0 ? (
          <div className="p-10 rounded-2xl border border-slate-800 bg-slate-900/50 text-center text-xs text-slate-400">
            No archived reports found.
          </div>
        ) : (
          <div className="space-y-3">
            {reports.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <h4 className="font-semibold text-white text-sm">{item.title}</h4>
                  <p className="text-slate-400 mt-0.5">
                    v{item.version} · {item.type} · {item.author} · {new Date(item.updatedAt).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void downloadReportExport(item.id, 'pdf')}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700 inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" /> PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRestore(item.id)}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-emerald-200 inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Unarchive
                  </button>
                  <Link
                    href={`/reports/${encodeURIComponent(item.id)}`}
                    className="px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white inline-flex items-center gap-1"
                  >
                    Open <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
