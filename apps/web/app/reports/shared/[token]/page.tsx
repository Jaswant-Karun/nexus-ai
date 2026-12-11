'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { downloadReportExport, type ReportSection } from '@/services/project-report.service';
import { AlertCircle, Download, RefreshCw } from 'lucide-react';

interface SharedReportPayload {
  id: string;
  title: string;
  type: string;
  status: string;
  summary: string;
  contentMarkdown: string;
  sections: ReportSection[];
  version: number;
  authorName: string;
  projectName?: string | null;
  accessLevel: string;
  shareToken: string;
}

export default function SharedReportPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? '';

  const [report, setReport] = useState<SharedReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    fetch(`/api/reports/shared/${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as {
          success?: boolean;
          error?: string;
          data?: SharedReportPayload;
        } | null;
        if (!res.ok || !body?.success || !body.data) {
          throw new Error(body?.error ?? 'Share link unavailable');
        }
        setReport(body.data);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load shared report'))
      .finally(() => setLoading(false));
  }, [token]);

  return (
    <ModuleLayout
      title={report?.title ?? 'Shared Intelligence Report'}
      subtitle={report ? `Shared by ${report.authorName} · v${report.version} (${report.accessLevel})` : 'External report viewer'}
      actions={
        <div className="flex items-center gap-2">
          {report && (
            <button
              type="button"
              onClick={() => void downloadReportExport(report.id, 'pdf', undefined, report.shareToken)}
              className="px-3.5 py-1.5 rounded-xl bg-indigo-600 text-xs font-semibold text-white inline-flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" /> Export PDF
            </button>
          )}
          <Link href="/reports" className="px-3 py-1.5 rounded-xl bg-slate-800 text-xs text-white">
            Reports Hub
          </Link>
        </div>
      }
    >
      {loading ? (
        <div className="p-12 text-center text-xs text-slate-400">
          <RefreshCw className="w-4 h-4 animate-spin inline mr-2" /> Verifying share token...
        </div>
      ) : error || !report ? (
        <div className="p-8 rounded-2xl border border-rose-500/40 bg-rose-950/40 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400" />
          <span>{error ?? 'Share link invalid or expired.'}</span>
        </div>
      ) : (
        <div className="space-y-5">
          {report.summary && (
            <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800">
              <div className="text-[11px] uppercase tracking-wider text-indigo-400 font-semibold mb-1">
                Executive Summary
              </div>
              <p className="text-sm text-slate-200">{report.summary}</p>
            </div>
          )}
          {Array.isArray(report.sections) && report.sections.length > 0 ? (
            report.sections.map((sec, i) => (
              <div key={i} className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-2">
                <h3 className="text-base font-bold text-white">{sec.heading}</h3>
                <p className="text-xs sm:text-sm text-slate-300 whitespace-pre-wrap">{sec.content}</p>
              </div>
            ))
          ) : (
            <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
              <pre className="whitespace-pre-wrap text-xs sm:text-sm text-slate-200 font-sans">
                {report.contentMarkdown}
              </pre>
            </div>
          )}
        </div>
      )}
    </ModuleLayout>
  );
}
