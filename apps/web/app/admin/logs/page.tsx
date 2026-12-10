'use client';

import React, { useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { Terminal, RefreshCw, Search } from 'lucide-react';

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

const mockAuditLogs = [
  { time: '12:08:14', level: 'INFO', actor: 'Jaswant Karun', event: 'Dispatched Food Delivery System DAG execution #1094', ip: '127.0.0.1' },
  { time: '11:42:01', level: 'INFO', actor: 'System Worker', event: 'Automated pgvector indexing completed for 48 chunks', ip: 'internal-cluster' },
  { time: '10:14:28', level: 'WARN', actor: 'Agent 3 Critic', event: 'Detected schema mismatch in Node 2 output; consensus triggered repair', ip: 'internal-cluster' },
  { time: '09:00:02', level: 'INFO', actor: 'Health Daemon', event: 'FastAPI microservice heartbeat: 200 OK (port 8001)', ip: '127.0.0.1' },
];

export default function AdminLogsPage() {
  const [search, setSearch] = useState('');

  const filtered = mockAuditLogs.filter(l =>
    l.actor.toLowerCase().includes(search.toLowerCase()) ||
    l.event.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <ModuleLayout
      title="Cluster Audit & Security Event Logs"
      subtitle="Immutable super-admin security audit trail recording user logins, role changes, and agent actions"
      subnav={adminSubnav}
      actions={
        <button
          onClick={() => window.location.reload()}
          className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 transition-all flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh Audit Trail
        </button>
      }
    >
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="relative w-full max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search audit trail..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>
          <span className="text-xs text-slate-400 font-mono">SOC2 Compliant Audit Trail</span>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-slate-300 space-y-2 max-h-[500px] overflow-y-auto">
          {filtered.map((l, i) => (
            <div key={i} className="flex items-start gap-3 hover:bg-slate-900/50 p-2 rounded transition-colors">
              <span className="text-slate-500">{l.time}</span>
              <span className={`px-1.5 rounded text-[10px] font-bold ${
                l.level === 'INFO' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-amber-500/20 text-amber-400'
              }`}>{l.level}</span>
              <span className="text-indigo-400 font-bold whitespace-nowrap">[{l.actor}]</span>
              <span className="text-slate-200 flex-1">{l.event}</span>
              <span className="text-slate-600 text-[11px] whitespace-nowrap">{l.ip}</span>
            </div>
          ))}
        </div>
      </div>
    </ModuleLayout>
  );
}
