'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  downloadReportExport,
  listReports,
  type ReportSummary,
} from '@/services/project-report.service';
import { ArrowLeft, Download, FileCode, FileText, RefreshCw } from 'lucide-react';

const reportsSubnav = [
  { label: 'All Reports', href: '/reports' },
  { label: 'Create Report', href: '/reports/create' },
  { label: 'Export Engine', href: '/reports/export' },
  { label: 'Archive History', href: '/reports/history' },
];

export default function ReportsExportPage() {
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listReports()
      .then((list) => {
        setReports(list);
        if (list[0]?.id) setSelectedId(list[0].id);
      })
      .finally(() => setLoading(false));
  }, []);

  const handleExport = async (fmt: 'pdf' | 'md' | 'json') => {
    if (!selectedId) return;
    setDownloading(fmt);
    setError(null);
    try {
      await downloadReportExport(selectedId, fmt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setDownloading(null);
    }
  };

  return (
    <ModuleLayout
      title="Report Export Engine"
      subtitle="Export real PostgreSQL reports as standards-compliant PDF documents, Markdown, or structured JSON."
      subnav={reportsSubnav}
      actions={
        <Link
          href="/reports"
          className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Reports
        </Link>
      }
    >
      <div className="max-w-2xl mx-auto space-y-6">
        {loading ? (
          <div className="p-10 text-center text-xs text-slate-400">
            <RefreshCw className="w-4 h-4 animate-spin inline mr-2" /> Loading persisted reports...
          </div>
        ) : reports.length === 0 ? (
          <div className="p-10 rounded-2xl border border-slate-800 bg-slate-900/60 text-center text-xs text-slate-400">
            No reports available to export yet. Create a report first.
          </div>
        ) : (
          <div className="p-6 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-5">
            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-2">Select Persisted Report</label>
              <select
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
              >
                {reports.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} (v{r.version} · {r.status})
                  </option>
                ))}
              </select>
            </div>

            {error && <p className="text-xs text-rose-400">{error}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                disabled={downloading !== null}
                onClick={() => void handleExport('pdf')}
                className="p-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex flex-col items-center gap-2"
              >
                <FileText className="w-5 h-5" />
                <span>{downloading === 'pdf' ? 'Generating PDF...' : 'Download PDF'}</span>
              </button>
              <button
                type="button"
                disabled={downloading !== null}
                onClick={() => void handleExport('md')}
                className="p-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex flex-col items-center gap-2"
              >
                <Download className="w-5 h-5" />
                <span>{downloading === 'md' ? 'Exporting...' : 'Download Markdown'}</span>
              </button>
              <button
                type="button"
                disabled={downloading !== null}
                onClick={() => void handleExport('json')}
                className="p-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex flex-col items-center gap-2"
              >
                <FileCode className="w-5 h-5 text-emerald-400" />
                <span>{downloading === 'json' ? 'Exporting...' : 'Download JSON'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
