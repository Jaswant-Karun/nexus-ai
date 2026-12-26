'use client';

import React, { useCallback, useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { authFetch } from '@/lib/auth-fetch';
import { RefreshCw, AlertCircle, CheckCircle2, XCircle } from 'lucide-react';

const integrationsSubnav = [
  { label: 'All Integrations', href: '/integrations' },
  { label: 'API Connectors', href: '/integrations/apis' },
  { label: 'Webhooks', href: '/integrations/webhooks' },
  { label: 'Marketplace', href: '/integrations/marketplace' },
  { label: 'Plugins', href: '/integrations/plugins' },
];

interface HealthService {
  status?: string;
  latencyMs?: number;
}

interface HealthResponse {
  services?: Record<string, HealthService>;
}

interface ModelCatalogItem {
  id: string;
  provider?: string;
  available?: boolean;
}

export default function IntegrationsPage() {
  const [services, setServices] = useState<Record<string, HealthService>>({});
  const [models, setModels] = useState<ModelCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [hRes, mRes] = await Promise.all([
        authFetch('/api/health'),
        authFetch('/api/models'),
      ]);
      const hJson = (await hRes.json().catch(() => ({}))) as HealthResponse;
      const mJson = (await mRes.json().catch(() => ({}))) as {
        data?: { models?: ModelCatalogItem[] };
      };
      setServices(hJson.services ?? {});
      setModels(mJson.data?.models ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to inspect live integrations');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const serviceEntries = Object.entries(services);
  const providerMap = new Map<string, boolean>();
  for (const m of models) {
    const p = m.provider ?? 'unknown';
    providerMap.set(p, Boolean(providerMap.get(p) || m.available));
  }

  return (
    <ModuleLayout
      title="Platform Integrations & Connected Services"
      subtitle="Live runtime status of infrastructure services and configured AI model providers"
      subnav={integrationsSubnav}
      actions={
        <button
          type="button"
          onClick={() => void loadStatus()}
          className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh Status
        </button>
      }
    >
      {error && (
        <div className="mb-4 p-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => void loadStatus()}
            className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center text-xs text-slate-400">
          Checking live integrations…
        </div>
      ) : (
        <div className="space-y-6">
          <div>
            <h3 className="text-sm font-bold text-white mb-3">Core Infrastructure Services</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {serviceEntries.map(([name, info]) => {
                const ok = info.status === 'healthy' || info.status === 'ok';
                return (
                  <div key={name} className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-white capitalize">{name}</p>
                      <p className="text-xs text-slate-400">
                        {info.latencyMs !== undefined ? `${info.latencyMs} ms` : 'Status probe'}
                      </p>
                    </div>
                    <span className={`text-xs font-semibold flex items-center gap-1 ${ok ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {ok ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                      {info.status ?? 'unavailable'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold text-white mb-3">Configured AI Providers</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[...providerMap.entries()].map(([provider, available]) => (
                <div key={provider} className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 flex items-center justify-between">
                  <span className="text-sm font-semibold text-white capitalize">{provider}</span>
                  <span className={`text-xs font-semibold ${available ? 'text-emerald-400' : 'text-slate-400'}`}>
                    {available ? 'Configured' : 'API Key Missing'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </ModuleLayout>
  );
}
