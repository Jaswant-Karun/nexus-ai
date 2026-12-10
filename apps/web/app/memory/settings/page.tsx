'use client';

import React, { useEffect, useState } from 'react';
import ModuleLayout from '@/components/layout/ModuleLayout';
import { memorySubnav } from '@/app/memory/page';
import { memoryService, type MemoryPolicyRecord } from '@/services/memory.service';
import { Check, Loader2, ShieldAlert, Trash2 } from 'lucide-react';

export default function MemorySettingsPage() {
  const [policy, setPolicy] = useState<MemoryPolicyRecord>({
    memoryEnabled: true,
    autoApproveLongTerm: false,
    shortTermTtlHours: 24,
    workingTtlHours: 4,
    longTermRetentionDays: 90,
    agentContextRetentionDays: 30,
    projectRetentionDays: 180,
    semanticSearchEnabled: true,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmPurgeScope, setConfirmPurgeScope] = useState<string | null>(null);

  useEffect(() => {
    memoryService
      .getPolicy()
      .then((res) => {
        if (res.success && res.data) setPolicy(res.data);
      })
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await memoryService.updatePolicy(policy);
      if (res.success && res.data) {
        setPolicy(res.data);
        setStatusMsg('Memory retention policies saved.');
      } else {
        setStatusMsg(res.error || 'Failed to save policies.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handlePurge = async (scope?: string) => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await memoryService.purge(scope);
      if (res.success) {
        setStatusMsg(`Purged ${res.cleared ?? 0} memory records and cleaned Qdrant vectors.`);
      } else {
        setStatusMsg(res.error || 'Purge failed.');
      }
    } finally {
      setConfirmPurgeScope(null);
      setSaving(false);
    }
  };

  return (
    <ModuleLayout
      title="Memory Privacy & Retention Policies"
      subtitle="Control automatic capture, approval gates, TTL expiration, semantic indexing, and deletion"
      subnav={memorySubnav}
    >
      <div className="max-w-3xl space-y-6">
        {statusMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-center gap-2">
            <Check className="w-4 h-4" /> {statusMsg}
          </div>
        )}

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading policy...
          </div>
        ) : (
          <>
            <div className="p-5 sm:p-6 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-sm font-semibold text-white">Enable Persistent Memory</h3>
                  <p className="text-xs text-slate-400">
                    When disabled, chat and agents will neither record nor recall workspace memories.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={policy.memoryEnabled}
                  onChange={(e) => setPolicy((p) => ({ ...p, memoryEnabled: e.target.checked }))}
                  className="w-5 h-5 accent-indigo-600"
                />
              </div>

              <div className="flex items-start justify-between gap-4 pt-4 border-t border-slate-800">
                <div>
                  <h3 className="text-sm font-semibold text-white">Auto-Approve Suggested Long-Term Facts</h3>
                  <p className="text-xs text-slate-400">
                    Leave unchecked to require explicit user approval before durable facts enter recall.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={policy.autoApproveLongTerm}
                  onChange={(e) => setPolicy((p) => ({ ...p, autoApproveLongTerm: e.target.checked }))}
                  className="w-5 h-5 accent-indigo-600"
                />
              </div>

              <div className="flex items-start justify-between gap-4 pt-4 border-t border-slate-800">
                <div>
                  <h3 className="text-sm font-semibold text-white">Qdrant Semantic Memory Search</h3>
                  <p className="text-xs text-slate-400">
                    Index approved memories into Qdrant for vector similarity recall.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={policy.semanticSearchEnabled}
                  onChange={(e) => setPolicy((p) => ({ ...p, semanticSearchEnabled: e.target.checked }))}
                  className="w-5 h-5 accent-indigo-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-800">
                <label className="space-y-1 text-xs">
                  <span className="text-slate-300">Working Memory TTL (hours)</span>
                  <input
                    type="number"
                    min={1}
                    max={168}
                    value={policy.workingTtlHours}
                    onChange={(e) => setPolicy((p) => ({ ...p, workingTtlHours: Number(e.target.value) || 4 }))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-slate-300">Session / Conversation TTL (hours)</span>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={policy.shortTermTtlHours}
                    onChange={(e) => setPolicy((p) => ({ ...p, shortTermTtlHours: Number(e.target.value) || 24 }))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-slate-300">Long-Term Retention (days)</span>
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={policy.longTermRetentionDays}
                    onChange={(e) => setPolicy((p) => ({ ...p, longTermRetentionDays: Number(e.target.value) || 90 }))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-slate-300">Agent Context Retention (days)</span>
                  <input
                    type="number"
                    min={1}
                    max={730}
                    value={policy.agentContextRetentionDays}
                    onChange={(e) => setPolicy((p) => ({ ...p, agentContextRetentionDays: Number(e.target.value) || 30 }))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white"
                  />
                </label>
              </div>

              <button
                onClick={() => void handleSave()}
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold text-white"
              >
                {saving ? 'Saving...' : 'Save Policy Changes'}
              </button>
            </div>

            {/* Danger / Purge Controls */}
            <div className="p-5 sm:p-6 rounded-2xl bg-rose-500/5 border border-rose-500/20 space-y-4">
              <div className="flex items-center gap-2 text-rose-400 text-sm font-semibold">
                <ShieldAlert className="w-4 h-4" /> Data Wipe & Vector Cleanup
              </div>
              <p className="text-xs text-slate-400">
                Delete your stored memories from PostgreSQL and remove their corresponding embeddings from Qdrant.
              </p>

              <div className="flex flex-wrap gap-2">
                {['working', 'conversation', 'agent', 'ALL'].map((target) => (
                  <button
                    key={target}
                    onClick={() => setConfirmPurgeScope(target)}
                    className="px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-xs font-semibold text-rose-300 flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {target === 'ALL' ? 'Purge All My Memories' : `Clear ${target}`}
                  </button>
                ))}
              </div>

              {confirmPurgeScope && (
                <div className="p-3 rounded-xl bg-slate-950 border border-rose-500/40 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="text-rose-200">
                    Confirm permanent deletion of <strong>{confirmPurgeScope}</strong> memories?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setConfirmPurgeScope(null)}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={() => void handlePurge(confirmPurgeScope === 'ALL' ? undefined : confirmPurgeScope)}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold"
                    >
                      Confirm Purge
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </ModuleLayout>
  );
}
