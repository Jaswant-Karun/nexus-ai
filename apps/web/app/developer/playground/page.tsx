'use client';

import React, { useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { authFetch } from '@/lib/auth-fetch';
import { Copy, Check, Play, AlertCircle } from 'lucide-react';

const devSubnav = [
  { label: 'Developer Portal', href: '/developer' },
  { label: 'API Reference', href: '/developer/api-docs' },
  { label: 'SDKs & Libraries', href: '/developer/sdk' },
  { label: 'API Playground', href: '/developer/playground' },
  { label: 'Webhooks', href: '/developer/webhooks' },
  { label: 'API Keys', href: '/developer/api-keys' },
  { label: 'Developer Logs', href: '/developer/logs' },
];

export default function ApiPlaygroundPage() {
  const [method, setMethod] = useState<'GET' | 'POST' | 'DELETE'>('GET');
  const [endpoint, setEndpoint] = useState('/api/agents/catalog');
  const [requestBody, setRequestBody] = useState(
    JSON.stringify(
      {
        agent_type: 'research',
        task: 'Synthesize quarterly AI research trends into a 3-bullet brief.',
      },
      null,
      2
    )
  );
  const [responseStatus, setResponseStatus] = useState<number | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [responseOutput, setResponseOutput] = useState<string>('// Click "Run Request" to execute a live API call');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleExecute = async () => {
    if (isLoading) return;
    const cleanPath = endpoint.trim();
    if (!cleanPath.startsWith('/api/')) {
      setError('Playground only executes internal /api/* routes.');
      return;
    }

    setIsLoading(true);
    setError(null);
    const start = performance.now();
    try {
      const init: RequestInit = { method };
      if (method === 'POST') {
        JSON.parse(requestBody);
        init.headers = { 'Content-Type': 'application/json' };
        init.body = requestBody;
      }
      const res = await authFetch(cleanPath, init);
      const elapsed = Math.round(performance.now() - start);
      const text = await res.text();
      setResponseStatus(res.status);
      setLatencyMs(elapsed);
      try {
        setResponseOutput(JSON.stringify(JSON.parse(text), null, 2));
      } catch {
        setResponseOutput(text);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setIsLoading(false);
    }
  };

  const copyToClipboard = () => {
    navigator.clipboard.writeText(responseOutput);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <ModuleLayout
      title="Interactive API Playground"
      subtitle="Send live authenticated requests to /api/* routes and inspect real responses"
      subnav={devSubnav}
      actions={
        <button
          type="button"
          onClick={() => void handleExecute()}
          disabled={isLoading}
          className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-all flex items-center gap-1.5 shadow-md shadow-indigo-600/30"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          {isLoading ? 'Sending…' : 'Run Request'}
        </button>
      }
    >
      {error && (
        <div className="mb-4 p-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
          <div className="flex flex-col sm:flex-row gap-2">
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as 'GET' | 'POST' | 'DELETE')}
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs font-semibold text-white"
            >
              <option value="GET">GET</option>
              <option value="POST">POST</option>
              <option value="DELETE">DELETE</option>
            </select>
            <input
              type="text"
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
              placeholder="/api/health"
              className="flex-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs font-mono text-white"
            />
          </div>

          {method === 'POST' && (
            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-2">JSON Payload</label>
              <textarea
                rows={10}
                value={requestBody}
                onChange={(e) => setRequestBody(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs font-mono text-white"
              />
            </div>
          )}
        </div>

        <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-300">Response</span>
              {responseStatus !== null && (
                <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 font-mono">
                  HTTP {responseStatus}
                </span>
              )}
              {latencyMs !== null && <span className="text-slate-400">{latencyMs} ms</span>}
            </div>
            <button
              type="button"
              onClick={copyToClipboard}
              className="text-xs text-slate-400 hover:text-white flex items-center gap-1"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="whitespace-pre-wrap text-xs font-mono text-slate-200 bg-slate-950 p-4 rounded-xl border border-slate-800 max-h-[380px] overflow-auto">
            {responseOutput}
          </pre>
        </div>
      </div>
    </ModuleLayout>
  );
}
