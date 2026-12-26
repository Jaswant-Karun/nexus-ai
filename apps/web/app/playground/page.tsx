'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { authFetch } from '@/lib/auth-fetch';
import { Play, RotateCcw, Copy, Check, AlertCircle } from 'lucide-react';

const studioSubnav = [
  { label: 'Playground', href: '/playground' },
  { label: 'Prompt Library', href: '/prompt-library' },
  { label: 'Prompt Builder', href: '/prompt-builder' },
  { label: 'Response Viewer', href: '/response-viewer' },
  { label: 'Agent Canvas', href: '/canvas' },
];

interface ModelInfo {
  id: string;
  label?: string;
  available?: boolean;
}

export default function PlaygroundPage() {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [model, setModel] = useState('auto');
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(2048);
  const [systemPrompt, setSystemPrompt] = useState('You are an expert autonomous software engineer and system architect.');
  const [userPrompt, setUserPrompt] = useState('Explain how to architect a high-scale event-driven multi-agent system.');
  const [response, setResponse] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadModels = useCallback(async () => {
    try {
      const res = await authFetch('/api/models');
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: { models?: ModelInfo[] };
      };
      if (res.ok && json.success && json.data?.models) {
        setModels(json.data.models.filter((m) => m.available !== false));
      }
    } catch {
      // Keep default auto model if catalog fetch fails
    }
  }, []);

  useEffect(() => {
    void loadModels();
  }, [loadModels]);

  const handleRun = async () => {
    if (loading || !userPrompt.trim()) return;
    setLoading(true);
    setError(null);
    setResponse('');
    try {
      const res = await authFetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature,
          max_tokens: maxTokens,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        content?: string;
        reply?: string;
        error?: string;
        data?: { content?: string };
      };
      if (!res.ok) {
        throw new Error(data.error || `Model inference failed (${res.status})`);
      }
      setResponse(data.content || data.reply || data.data?.content || JSON.stringify(data, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Model inference request failed');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(response);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <ModuleLayout
      title="Multi-Model AI Playground"
      subtitle="Live experimentation lab connected to /api/chat and /api/models"
      subnav={studioSubnav}
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setUserPrompt('');
              setResponse('');
              setError(null);
            }}
            className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 transition-all flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
          <button
            type="button"
            onClick={() => void handleRun()}
            disabled={loading || !userPrompt.trim()}
            className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-all shadow-md shadow-indigo-600/30 flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5 fill-white" /> {loading ? 'Inferring…' : 'Run Model'}
          </button>
        </div>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
          <div>
            <label className="text-xs font-semibold text-slate-300 block mb-1.5">Model</label>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
            >
              <option value="auto">Auto Router</option>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label ?? m.id}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-300 block mb-1.5">
              Temperature ({temperature.toFixed(1)})
            </label>
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.1}
              value={temperature}
              onChange={(e) => setTemperature(parseFloat(e.target.value))}
              className="w-full accent-indigo-500"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-300 block mb-1.5">Max Tokens</label>
            <input
              type="number"
              min={64}
              max={8192}
              value={maxTokens}
              onChange={(e) => setMaxTokens(parseInt(e.target.value, 10) || 1024)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-300 block mb-1.5">System Prompt</label>
            <textarea
              rows={4}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white"
            />
          </div>
        </div>

        <div className="lg:col-span-2 space-y-4">
          <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
            <label className="text-xs font-semibold text-slate-300 block">User Prompt</label>
            <textarea
              rows={5}
              value={userPrompt}
              onChange={(e) => setUserPrompt(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white"
            />
          </div>

          {error && (
            <div className="p-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs flex items-center justify-between gap-3">
              <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {error}
              </span>
              <button
                type="button"
                onClick={() => void handleRun()}
                className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold"
              >
                Retry
              </button>
            </div>
          )}

          <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">Model Output</span>
              {response && (
                <button
                  type="button"
                  onClick={handleCopy}
                  className="text-xs text-slate-400 hover:text-white flex items-center gap-1"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              )}
            </div>
            <pre className="whitespace-pre-wrap text-xs sm:text-sm text-slate-200 bg-slate-950 p-4 rounded-xl border border-slate-800 min-h-[160px]">
              {loading ? 'Generating response…' : response || 'Run a prompt to inspect real model output.'}
            </pre>
          </div>
        </div>
      </div>
    </ModuleLayout>
  );
}
