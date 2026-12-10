'use client';

import React, { useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { Terminal, Filter, Download, RefreshCw, CheckCircle, AlertTriangle, XCircle } from 'lucide-react';

const devSubnav = [
  { label: 'Developer Portal', href: '/developer' },
  { label: 'API Reference', href: '/developer/api-docs' },
  { label: 'SDKs & Libraries', href: '/developer/sdk' },
  { label: 'API Playground', href: '/developer/playground' },
  { label: 'Webhooks', href: '/developer/webhooks' },
  { label: 'API Keys', href: '/developer/api-keys' },
  { label: 'Developer Logs', href: '/developer/logs' },
];

export default function DeveloperLogsPage() {
  const [filter, setFilter] = useState<'ALL' | '2XX' | '4XX' | '5XX'>('ALL');
  
  const initialLogs = [
    { id: 'req_101', method: 'POST', path: '/api/v1/agents/dispatch', status: 200, duration: '142ms', ip: '192.168.1.45', timestamp: '17:49:12' },
    { id: 'req_102', method: 'GET', path: '/api/v1/storage/documents', status: 200, duration: '45ms', ip: '10.0.0.12', timestamp: '17:48:55' },
    { id: 'req_103', method: 'POST', path: '/api/v1/workflows/dag-execute', status: 400, duration: '82ms', ip: '192.168.1.45', timestamp: '17:47:30' },
    { id: 'req_104', method: 'GET', path: '/api/v1/agents/memory/vector-search', status: 200, duration: '210ms', ip: '172.16.0.4', timestamp: '17:46:02' },
    { id: 'req_105', method: 'DELETE', path: '/api/v1/projects/tasks/task-99', status: 204, duration: '60ms', ip: '192.168.1.45', timestamp: '17:44:19' },
    { id: 'req_106', method: 'POST', path: '/api/v1/integrations/n8n/webhook', status: 500, duration: '1205ms', ip: '54.210.99.1', timestamp: '17:40:01' },
  ];

  const filteredLogs = initialLogs.filter(log => {
    if (filter === '2XX') return log.status >= 200 && log.status < 300;
    if (filter === '4XX') return log.status >= 400 && log.status < 500;
    if (filter === '5XX') return log.status >= 500;
    return true;
  });

  return (
    <ModuleLayout
      title="Developer API & Ingestion Logs"
      subtitle="Real-time telemetry stream of incoming REST calls, webhook invocations, and SDK traces"
      subnav={devSubnav}
      actions={
        <div className="flex items-center gap-2">
          <button className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition-all flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <button className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-all flex items-center gap-1.5 shadow-md shadow-indigo-600/30">
            <Download className="w-3.5 h-3.5" /> Export Logs
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Filter Bar */}
        <div className="flex items-center justify-between bg-slate-900/60 p-3 rounded-2xl border border-slate-800">
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-slate-400" />
            <span className="text-xs text-slate-400">Filter by Status:</span>
            {(['ALL', '2XX', '4XX', '5XX'] as const).map((code) => (
              <button
                key={code}
                onClick={() => setFilter(code)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all ${
                  filter === code
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {code}
              </button>
            ))}
          </div>
          <span className="text-xs font-mono text-slate-400">Displaying {filteredLogs.length} events</span>
        </div>

        {/* Logs Table */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-950/80 border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="p-3.5">Timestamp</th>
                  <th className="p-3.5">Method</th>
                  <th className="p-3.5">Endpoint</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5">Duration</th>
                  <th className="p-3.5">IP Address</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="p-3.5 text-slate-400">{log.timestamp}</td>
                    <td className="p-3.5">
                      <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                        log.method === 'POST' ? 'bg-indigo-500/20 text-indigo-400' :
                        log.method === 'GET' ? 'bg-emerald-500/20 text-emerald-400' :
                        'bg-rose-500/20 text-rose-400'
                      }`}>
                        {log.method}
                      </span>
                    </td>
                    <td className="p-3.5 text-white font-medium">{log.path}</td>
                    <td className="p-3.5">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        log.status < 300 ? 'bg-emerald-500/10 text-emerald-400' :
                        log.status < 500 ? 'bg-amber-500/10 text-amber-400' :
                        'bg-rose-500/10 text-rose-400'
                      }`}>
                        {log.status < 300 ? <CheckCircle className="w-3 h-3" /> :
                         log.status < 500 ? <AlertTriangle className="w-3 h-3" /> :
                         <XCircle className="w-3 h-3" />}
                        {log.status}
                      </span>
                    </td>
                    <td className="p-3.5 text-slate-400">{log.duration}</td>
                    <td className="p-3.5 text-slate-500">{log.ip}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </ModuleLayout>
  );
}
