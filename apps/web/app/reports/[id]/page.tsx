'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import ModuleLayout from '@/components/layout/ModuleLayout';
import {
  createReportShare,
  deleteReport,
  downloadReportExport,
  getReport,
  restoreReportVersion,
  revokeReportShare,
  updateReport,
  type ReportDetail,
  type ReportSummary,
} from '@/services/project-report.service';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  History,
  Link2,
  RefreshCw,
  RotateCcw,
  Save,
  Share2,
  Trash2,
} from 'lucide-react';

const reportsSubnav = [
  { label: 'All Reports', href: '/reports' },
  { label: 'Create Report', href: '/reports/create' },
  { label: 'Export Engine', href: '/reports/export' },
  { label: 'Archive History', href: '/reports/history' },
];

export default function ReportDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const reportId = params?.id ?? '';

  const [report, setReport] = useState<ReportDetail | null>(null);
  const [tab, setTab] = useState<'read' | 'edit' | 'versions' | 'share'>('read');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Edit form
  const [editTitle, setEditTitle] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editStatus, setEditStatus] = useState<ReportSummary['status']>('PUBLISHED');
  const [editMarkdown, setEditMarkdown] = useState('');
  const [changelog, setChangelog] = useState('');

  // Share form
  const [shareEmail, setShareEmail] = useState('');
  const [shareAccess, setShareAccess] = useState<'VIEW' | 'EDIT'>('VIEW');
  const [shareHours, setShareHours] = useState(72);

  const loadReport = useCallback(async () => {
    if (!reportId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getReport(reportId);
      setReport(data);
      setEditTitle(data.title);
      setEditSummary(data.summary);
      setEditStatus(data.status);
      setEditMarkdown(data.contentMarkdown);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load report');
    } finally {
      setLoading(false);
    }
  }, [reportId]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const canEdit = report?.myAccessLevel === 'OWNER' || report?.myAccessLevel === 'EDIT';
  const isOwner = report?.myAccessLevel === 'OWNER';

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!report) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await updateReport(report.id, {
        title: editTitle.trim(),
        summary: editSummary.trim(),
        status: editStatus,
        contentMarkdown: editMarkdown,
        changelog: changelog.trim() || 'Updated report draft',
      });
      setChangelog('');
      await loadReport();
      setNotice('Saved new report version.');
      setTab('read');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (version: number) => {
    if (!report) return;
    setBusy(true);
    setError(null);
    try {
      await restoreReportVersion(report.id, version);
      await loadReport();
      setNotice(`Restored snapshot from v${version}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed');
    } finally {
      setBusy(false);
    }
  };

  const handleShareUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!report || !shareEmail.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await createReportShare(report.id, {
        email: shareEmail.trim(),
        accessLevel: shareAccess,
        expiresInHours: shareHours,
      });
      setShareEmail('');
      await loadReport();
      setNotice('User share permission granted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Share failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateLink = async () => {
    if (!report) return;
    setBusy(true);
    setError(null);
    try {
      await createReportShare(report.id, {
        isPublicLink: true,
        expiresInHours: shareHours,
      });
      await loadReport();
      setNotice('Created shareable read-only link.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Link generation failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!report || !confirm(`Delete report "${report.title}"?`)) return;
    await deleteReport(report.id);
    router.push('/reports');
  };

  return (
    <ModuleLayout
      title={report?.title ?? 'Report Reader'}
      subtitle={report ? `${report.type} · Author: ${report.authorName}` : 'Persisted intelligence deliverable'}
      badge={report ? `v${report.version} · ${report.status}` : undefined}
      subnav={reportsSubnav}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/reports"
            className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200 hover:bg-slate-800 inline-flex items-center gap-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Reports
          </Link>
          {report && (
            <>
              <button
                type="button"
                onClick={() => void downloadReportExport(report.id, 'pdf')}
                className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" /> PDF
              </button>
              <button
                type="button"
                onClick={() => void downloadReportExport(report.id, 'md')}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700"
              >
                Markdown
              </button>
              <button
                type="button"
                onClick={() => void downloadReportExport(report.id, 'json')}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700"
              >
                JSON
              </button>
              {isOwner && (
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="p-2 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20"
                  title="Delete report"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          )}
        </div>
      }
    >
      {error && (
        <div className="mb-4 p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400" /> {error}
        </div>
      )}
      {notice && (
        <div className="mb-4 p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" /> {notice}
        </div>
      )}

      {loading && !report ? (
        <div className="p-12 text-center text-sm text-slate-400">
          <RefreshCw className="w-4 h-4 animate-spin inline mr-2" /> Loading report...
        </div>
      ) : !report ? (
        <div className="p-10 rounded-2xl border border-slate-800 bg-slate-900/60 text-center text-sm text-slate-400">
          Report not found or access denied.
        </div>
      ) : (
        <div className="space-y-5">
          {/* Sub-tabs */}
          <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
            <button
              type="button"
              onClick={() => setTab('read')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold ${
                tab === 'read' ? 'bg-indigo-600 text-white' : 'bg-slate-900 text-slate-400 border border-slate-800'
              }`}
            >
              Read Report
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={() => setTab('edit')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 ${
                  tab === 'edit' ? 'bg-indigo-600 text-white' : 'bg-slate-900 text-slate-400 border border-slate-800'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" /> Edit & Version
              </button>
            )}
            <button
              type="button"
              onClick={() => setTab('versions')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 ${
                tab === 'versions' ? 'bg-indigo-600 text-white' : 'bg-slate-900 text-slate-400 border border-slate-800'
              }`}
            >
              <History className="w-3.5 h-3.5" /> Versions ({report.versions.length})
            </button>
            {isOwner && (
              <button
                type="button"
                onClick={() => setTab('share')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 ${
                  tab === 'share' ? 'bg-indigo-600 text-white' : 'bg-slate-900 text-slate-400 border border-slate-800'
                }`}
              >
                <Share2 className="w-3.5 h-3.5" /> Share & Access ({report.shares.length})
              </button>
            )}
          </div>

          {tab === 'read' && (
            <div className="space-y-5">
              {report.summary && (
                <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-indigo-400">
                    Executive Summary
                  </div>
                  <p className="text-sm leading-relaxed text-slate-200">{report.summary}</p>
                  {report.projectName && (
                    <div className="pt-1 text-xs text-cyan-300">
                      Linked Project:{' '}
                      <Link href={`/projects/${encodeURIComponent(report.projectId ?? '')}`} className="underline">
                        {report.projectName}
                      </Link>
                    </div>
                  )}
                </div>
              )}

              {Array.isArray(report.sections) && report.sections.length > 0 ? (
                report.sections.map((sec, idx) => (
                  <div key={idx} className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
                    <h3 className="text-base font-bold text-white">{sec.heading}</h3>
                    {sec.content && (
                      <div className="text-xs sm:text-sm text-slate-300 whitespace-pre-wrap leading-relaxed">
                        {sec.content}
                      </div>
                    )}
                    {sec.metrics && sec.metrics.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                        {sec.metrics.map((m, mi) => (
                          <div key={mi} className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                            <div className="text-[11px] text-slate-400">{m.label}</div>
                            <div className="text-sm font-bold text-white mt-0.5">{m.value}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <pre className="whitespace-pre-wrap text-xs sm:text-sm text-slate-200 font-sans leading-relaxed">
                    {report.contentMarkdown}
                  </pre>
                </div>
              )}
            </div>
          )}

          {tab === 'edit' && canEdit && (
            <form onSubmit={handleSaveEdit} className="space-y-4 rounded-2xl bg-slate-900/60 border border-slate-800 p-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="text-xs text-slate-400 block mb-1">Title</label>
                  <input
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Status</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as ReportSummary['status'])}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    <option value="DRAFT">Draft</option>
                    <option value="PUBLISHED">Published</option>
                    <option value="VERIFIED">Verified</option>
                    <option value="ARCHIVED">Archived</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Summary</label>
                <textarea
                  rows={3}
                  value={editSummary}
                  onChange={(e) => setEditSummary(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Markdown Body</label>
                <textarea
                  rows={12}
                  value={editMarkdown}
                  onChange={(e) => setEditMarkdown(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-200"
                />
              </div>
              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                <input
                  value={changelog}
                  onChange={(e) => setChangelog(e.target.value)}
                  placeholder="Version changelog summary (optional)"
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-5 py-2 text-xs font-semibold text-white"
                >
                  <Save className="w-4 h-4" /> Save v{report.version + 1}
                </button>
              </div>
            </form>
          )}

          {tab === 'versions' && (
            <div className="space-y-2.5">
              {report.versions.map((ver) => (
                <div
                  key={ver.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs"
                >
                  <div>
                    <div className="font-bold text-white">
                      v{ver.version} · {ver.title}
                    </div>
                    <div className="text-slate-400 mt-0.5">
                      {ver.changelog ?? 'Revision saved'} · {new Date(ver.createdAt).toLocaleString()}
                    </div>
                  </div>
                  {ver.version === report.version ? (
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                      Current
                    </span>
                  ) : (
                    canEdit && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRestore(ver.version)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-slate-200 hover:bg-slate-800"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Restore
                      </button>
                    )
                  )}
                </div>
              ))}
            </div>
          )}

          {tab === 'share' && isOwner && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl border border-slate-800 bg-slate-900/60 space-y-3">
                <h3 className="text-sm font-bold text-white">Share with User or Generate Expiring Link</h3>
                <form onSubmit={handleShareUser} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="email"
                    value={shareEmail}
                    onChange={(e) => setShareEmail(e.target.value)}
                    placeholder="Recipient email..."
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                  <select
                    value={shareAccess}
                    onChange={(e) => setShareAccess(e.target.value as 'VIEW' | 'EDIT')}
                    className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  >
                    <option value="VIEW">VIEW ONLY</option>
                    <option value="EDIT">CAN EDIT</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={shareHours}
                    onChange={(e) => setShareHours(Number(e.target.value) || 72)}
                    className="w-24 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                    title="Expires in hours"
                  />
                  <button
                    type="submit"
                    disabled={busy || !shareEmail.trim()}
                    className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-semibold text-white"
                  >
                    Grant Access
                  </button>
                </form>

                <div className="pt-2 border-t border-slate-800 flex items-center justify-between">
                  <span className="text-xs text-slate-400">Create a revocable share link (expires in {shareHours}h)</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCreateLink()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
                  >
                    <Link2 className="w-3.5 h-3.5" /> Generate Share Link
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {report.shares.map((s) => (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-semibold text-white">
                        {s.isPublicLink
                          ? `Share Link (/reports/shared/${s.shareToken})`
                          : s.sharedWithUser?.email ?? s.sharedWithEmail}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Access: {s.accessLevel}
                        {s.expiresAt ? ` · Expires ${new Date(s.expiresAt).toLocaleString()}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {s.shareToken && (
                        <button
                          type="button"
                          onClick={() => {
                            const full = `${window.location.origin}/reports/shared/${s.shareToken}`;
                            void navigator.clipboard?.writeText(full);
                            setNotice(`Copied share link: ${full}`);
                          }}
                          className="rounded-lg border border-slate-700 px-2.5 py-1 text-slate-200 hover:bg-slate-800 inline-flex items-center gap-1"
                        >
                          <Copy className="w-3 h-3" /> Copy
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          await revokeReportShare(report.id, s.id);
                          await loadReport();
                        }}
                        className="rounded-lg border border-rose-500/30 px-2.5 py-1 text-rose-300 hover:bg-rose-500/15"
                      >
                        Revoke
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </ModuleLayout>
  );
}
