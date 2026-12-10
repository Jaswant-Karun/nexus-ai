'use client';

import React, { useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { HardDrive, Download, RotateCcw, Plus, CheckCircle2, Clock } from 'lucide-react';

const adminSubnav = [
  { label: 'Admin Overview', href: '/admin' },
  { label: 'Users', href: '/admin/users' },
  { label: 'Organizations', href: '/admin/organizations' },
  { label: 'Fleet Agents', href: '/admin/agents' },
  { label: 'Model Providers', href: '/admin/models' },
  { label: 'Workflows', href: '/admin/workflows' },
  { label: 'Storage & DB', href: '/admin/storage' },
  { label: 'Cluster Logs', href: '/admin/logs' },
  { label: 'Security & SSO', href: '/admin/security' },
  { label: 'System Health', href: '/admin/system' },
  { label: 'Backups', href: '/admin/backups' },
  { label: 'Admin Settings', href: '/admin/settings' },
];

const backups = [
  { id: 'bak-2026-09-06-00', timestamp: 'Today, 00:00 UTC', size: '1.24 GB', type: 'Full Database Snapshot + pgvector', status: 'Healthy' },
  { id: 'bak-2026-09-05-00', timestamp: 'Yesterday, 00:00 UTC', size: '1.21 GB', type: 'Full Database Snapshot + pgvector', status: 'Healthy' },
  { id: 'bak-2026-09-04-00', timestamp: 'Sep 4, 00:00 UTC', size: '1.18 GB', type: 'Full Database Snapshot + pgvector', status: 'Healthy' },
];

export default function AdminBackupsPage() {
  return (
    <ModuleLayout
      title="Cluster Backups & Disaster Recovery"
      subtitle="Automated daily point-in-time database snapshots and disaster recovery restoration"
      subnav={adminSubnav}
      actions={
        <button
          onClick={() => alert("Creating manual snapshot backup now.")}
          className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-all shadow flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" /> Snapshot Now
        </button>
      }
    >
      <div className="space-y-4">
        {backups.map(b => (
          <div
            key={b.id}
            className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 hover:border-slate-700 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div>
              <div className="flex items-center gap-2 mb-1">
                <HardDrive className="w-4 h-4 text-amber-400" />
                <h4 className="text-sm font-bold text-white font-mono">{b.id}</h4>
                <span className="text-xs text-slate-400">({b.size})</span>
              </div>
              <div className="text-xs text-slate-400">
                {b.type} • Created {b.timestamp}
              </div>
            </div>

            <div className="flex items-center gap-3 self-end sm:self-center">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded-full">
                <CheckCircle2 className="w-3 h-3" /> {b.status}
              </span>
              <button
                onClick={() => alert(`Download backup archive ${b.id}`)}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                title="Download Archive"
              >
                <Download className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </ModuleLayout>
  );
}
