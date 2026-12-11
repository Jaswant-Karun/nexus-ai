'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  deleteReport,
  downloadReportExport,
  listProjects,
  listReports,
  type ProjectSummary,
  type ReportSummary,
} from '@/services/project-report.service';
import {
  AlertCircle,
  ArrowUpRight,
  Download,
  FileBarChart2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';

const reportsSubnav = [
  { label: 'All Reports', href: '/reports' },
  { label: 'Create Report', href: '/reports/create' },
  { label: 'Export Engine', href: '/reports/export' },
  { label: 'Archive History', href: '/reports/history' },
];

export default function ReportsHubPage() {
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [projectFilter, setProjectFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [repRes, projRes] = await Promise.all([
        listReports({
          q: search.trim() || undefined,
          status: statusFilter,
          projectId: projectFilter || undefined,
        }),
        listProjects().catch(() => []),
      ]);
      setReports(repRes);
      setProjects(projRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load reports');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, projectFilter]);

  useEffect(() => {
    const t = setTimeout(() => void loadReports(), 180);
    return () => clearTimeout(t);
  }, [loadReports]);

  const handleDelete = async (rep: ReportSummary) => {
    if (!confirm(`Delete report "${rep.title}" and all versions?`)) return;
    try {
      await deleteReport(rep.id);
      setReports((prev) => prev.filter((r) => r.id !== rep.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  return (
    <ModuleLayout
      title="Intelligence Reports & Enterprise Audits"
      subtitle="PostgreSQL-persisted, versioned intelligence reports synthesized from project telemetry and AWSE runs."
      badge={`${reports.length} Reports`}
      subnav={reportsSubnav}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/reports/export"
            className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700"
          >
            Export Engine
          </Link>
          <Link
            href="/reports/create"
            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> Generate Report
          </Link>
        </div>
      }
    >
      <div className="space-y-6">
        <div className="flex flex-col md:flex-row gap-3 p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reports by title, type, or summary..."
              className="w-full pl-9 pr-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs sm:text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200"
          >
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200"
          >
            <option value="ALL">All Statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="PUBLISHED">Published</option>
            <option value="VERIFIED">Verified</option>
            <option value="ARCHIVED">Archived</option>
          </select>
        </div>

        {error && (
          <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400" /> {error}
            </span>
            <button onClick={() => void loadReports()} className="underline">
              Retry
            </button>
          </div>
        )}

        {loading && reports.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">
            <RefreshCw className="w-4 h-4 animate-spin inline mr-2" /> Loading reports...
          </div>
        ) : reports.length === 0 ? (
          <div className="p-12 rounded-2xl bg-slate-900/50 border border-slate-800 text-center space-y-3">
            <FileBarChart2 className="w-9 h-9 text-slate-500 mx-auto" />
            <h3 className="text-base font-bold text-white">No persisted reports found</h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Generate a telemetry report, project audit, or import an AWSE execution report cleanly.
            </p>
            <Link
              href="/reports/create"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <Plus className="w-3.5 h-3.5" /> Generate Report
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {reports.map((rep) => (
              <div
                key={rep.id}
                className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 hover:border-indigo-500/40 transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-indigo-500/15 border border-indigo-500/30 px-2.5 py-0.5 text-[10px] font-semibold text-indigo-300">
                      {rep.status} · v{rep.version}
                    </span>
                    <span className="text-[11px] text-slate-400">{rep.type}</span>
                    {rep.projectName && (
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-cyan-300">
                        {rep.projectName}
                      </span>
                    )}
                  </div>
                  <Link href={`/reports/${encodeURIComponent(rep.id)}`} className="block group">
                    <h3 className="text-base font-bold text-white group-hover:text-indigo-300">
                      {rep.title}
                    </h3>
                  </Link>
                  <p className="text-xs text-slate-400 line-clamp-2">{rep.summary}</p>
                  <div className="text-[11px] text-slate-500">
                    Author: {rep.author} · Updated {new Date(rep.updatedAt).toLocaleDateString()}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void downloadReportExport(rep.id, 'pdf')}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" /> PDF
                  </button>
                  <Link
                    href={`/reports/${encodeURIComponent(rep.id)}`}
                    className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white inline-flex items-center gap-1"
                  >
                    Open <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => void handleDelete(rep)}
                    className="p-2 rounded-xl text-slate-500 hover:bg-rose-500/15 hover:text-rose-400"
                    title="Delete report"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModuleLayout>
  );
}
