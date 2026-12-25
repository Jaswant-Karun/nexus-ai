/**
 * NEXUS AI — Database-Backed Usage Tracking Store
 *
 * Persists per-request AI inference telemetry (provider, model, tokens, cost,
 * latency, success/failure, source attribution) in PostgreSQL (`AiUsageEvent`)
 * so analytics survive service restarts and scale across workers.
 *
 * Also maintains a bounded synchronous process cache so callers relying on
 * synchronous `UsageStore` interfaces remain non-blocking while flushing
 * writes asynchronously (awaitable via `flushUsageWrites()`).
 */

import { prisma } from "@/lib/prisma";
import { getAllModels, getModel } from "./config";
import type { ProviderId, UsageRecord, UsageSummary } from "./types";

export interface UsageStore {
  record(entry: UsageRecord): void;
  getSummary(): UsageSummary[];
  getRecent(limit?: number): UsageRecord[];
  clear(): void;
}

export interface PricingAssumption {
  modelId: string;
  name: string;
  provider: ProviderId;
  apiModel: string;
  tier: string;
  costPer1kInUsd: number;
  costPer1kOutUsd: number;
  billingNote: string;
}

export interface PersistedUsageModelRow {
  provider: string;
  model: string;
  requests: number;
  successCount: number;
  failureCount: number;
  errorRatePct: number | null;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
}

export interface PersistedUsageProviderSummary {
  provider: ProviderId;
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  successCount: number;
  failureCount: number;
  errorRatePct: number | null;
  avgLatencyMs: number | null;
  models: { model: string; requests: number; totalTokens: number; costUsd: number; avgLatencyMs: number | null; errorRatePct: number | null }[];
}

export interface PersistedUsageQueryResult {
  summary: PersistedUsageProviderSummary[];
  byModel: PersistedUsageModelRow[];
  bySource: Array<{
    source: string;
    requests: number;
    successCount: number;
    failureCount: number;
    totalTokens: number;
    costUsd: number;
    avgLatencyMs: number | null;
  }>;
  recent: Array<UsageRecord & { id: string }>;
  totals: {
    requests: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    costUsd: number;
    successCount: number;
    failureCount: number;
    avgLatencyMs: number | null;
    p50LatencyMs: number | null;
    p95LatencyMs: number | null;
    errorRatePct: number | null;
    avgTokensPerRequest: number | null;
  };
  pricingAssumptions: PricingAssumption[];
}

const MAX_CACHE_RECORDS = 2_000;
const pendingWrites = new Set<Promise<void>>();

export function getPricingAssumptions(): PricingAssumption[] {
  return getAllModels().map((m) => ({
    modelId: m.id,
    name: m.name,
    provider: m.provider,
    apiModel: m.apiModel,
    tier: m.tier,
    costPer1kInUsd: m.costPer1kIn,
    costPer1kOutUsd: m.costPer1kOut,
    billingNote:
      m.provider === "ollama"
        ? "Local self-hosted inference ($0.00 API cost; compute overhead excluded)"
        : "Estimated from configured model catalog per-1K token rates; actual vendor invoices may differ.",
  }));
}

export function estimateModelCostUsd(
  modelId: string,
  promptTokens: number,
  completionTokens: number,
): number {
  const def = getModel(modelId);
  if (!def) return 0;
  return Number(
    ((promptTokens * def.costPer1kIn + completionTokens * def.costPer1kOut) / 1000).toFixed(6),
  );
}

export async function persistUsageEvent(entry: UsageRecord): Promise<void> {
  if (!process.env.DATABASE_URL?.trim()) return;
  try {
    await prisma.aiUsageEvent.create({
      data: {
        organizationId: entry.organizationId ?? null,
        userId: entry.userId ?? null,
        source: entry.source ?? "chat",
        provider: entry.provider,
        model: entry.model,
        category: entry.category ?? null,
        promptTokens: Math.max(0, Math.round(entry.promptTokens || 0)),
        completionTokens: Math.max(0, Math.round(entry.completionTokens || 0)),
        totalTokens: Math.max(0, Math.round(entry.totalTokens || 0)),
        costUsd: entry.success ? Math.max(0, Number(entry.costUsd || 0)) : 0,
        latencyMs: Math.max(0, Math.round(entry.latencyMs || 0)),
        success: Boolean(entry.success),
        errorMessage: entry.errorMessage ? entry.errorMessage.slice(0, 1500) : null,
        metadata: entry.metadata ? (entry.metadata as never) : undefined,
        createdAt: entry.timestamp ? new Date(entry.timestamp) : new Date(),
      },
    });
  } catch (err) {
    console.warn("[ai/usage] Failed to persist AiUsageEvent:", err instanceof Error ? err.message : err);
  }
}

export function trackUsageEvent(entry: UsageRecord): Promise<void> {
  const job = persistUsageEvent(entry).finally(() => {
    pendingWrites.delete(job);
  });
  pendingWrites.add(job);
  return job;
}

export async function flushUsageWrites(): Promise<void> {
  if (pendingWrites.size === 0) return;
  await Promise.allSettled(Array.from(pendingWrites));
}

function percentile(sorted: number[], pct: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
}

export async function queryUsageAnalytics(params: {
  organizationId?: string;
  from?: Date;
  to?: Date;
  provider?: string;
  model?: string;
  source?: string;
  limit?: number;
}): Promise<PersistedUsageQueryResult> {
  await flushUsageWrites();

  const where: Record<string, unknown> = {};
  if (params.organizationId) {
    where.organizationId = params.organizationId;
  }
  if (params.provider) {
    where.provider = params.provider;
  }
  if (params.model) {
    where.model = params.model;
  }
  if (params.source) {
    where.source = params.source;
  }
  if (params.from || params.to) {
    where.createdAt = {
      ...(params.from ? { gte: params.from } : {}),
      ...(params.to ? { lte: params.to } : {}),
    };
  }

  const events = await prisma.aiUsageEvent.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 5_000,
  });

  const byProvider = new Map<
    string,
    {
      provider: ProviderId;
      requests: number;
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      costUsd: number;
      successCount: number;
      failureCount: number;
      latencies: number[];
      models: Map<
        string,
        {
          model: string;
          requests: number;
          successCount: number;
          failureCount: number;
          promptTokens: number;
          completionTokens: number;
          totalTokens: number;
          costUsd: number;
          latencies: number[];
        }
      >;
    }
  >();

  const bySourceMap = new Map<
    string,
    {
      source: string;
      requests: number;
      successCount: number;
      failureCount: number;
      totalTokens: number;
      costUsd: number;
      latencies: number[];
    }
  >();

  const allLatencies: number[] = [];
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let costUsd = 0;
  let successCount = 0;
  let failureCount = 0;

  for (const ev of events) {
    promptTokens += ev.promptTokens;
    completionTokens += ev.completionTokens;
    totalTokens += ev.totalTokens;
    costUsd += ev.costUsd;
    if (ev.success) successCount++;
    else failureCount++;
    if (ev.latencyMs > 0) allLatencies.push(ev.latencyMs);

    let pBucket = byProvider.get(ev.provider);
    if (!pBucket) {
      pBucket = {
        provider: ev.provider as ProviderId,
        requests: 0,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        costUsd: 0,
        successCount: 0,
        failureCount: 0,
        latencies: [],
        models: new Map(),
      };
      byProvider.set(ev.provider, pBucket);
    }

    pBucket.requests++;
    pBucket.promptTokens += ev.promptTokens;
    pBucket.completionTokens += ev.completionTokens;
    pBucket.totalTokens += ev.totalTokens;
    pBucket.costUsd += ev.costUsd;
    if (ev.success) pBucket.successCount++;
    else pBucket.failureCount++;
    if (ev.latencyMs > 0) pBucket.latencies.push(ev.latencyMs);

    let mBucket = pBucket.models.get(ev.model);
    if (!mBucket) {
      mBucket = {
        model: ev.model,
        requests: 0,
        successCount: 0,
        failureCount: 0,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        costUsd: 0,
        latencies: [],
      };
      pBucket.models.set(ev.model, mBucket);
    }
    mBucket.requests++;
    if (ev.success) mBucket.successCount++;
    else mBucket.failureCount++;
    mBucket.promptTokens += ev.promptTokens;
    mBucket.completionTokens += ev.completionTokens;
    mBucket.totalTokens += ev.totalTokens;
    mBucket.costUsd += ev.costUsd;
    if (ev.latencyMs > 0) mBucket.latencies.push(ev.latencyMs);

    const srcKey = ev.source || "chat";
    let sBucket = bySourceMap.get(srcKey);
    if (!sBucket) {
      sBucket = {
        source: srcKey,
        requests: 0,
        successCount: 0,
        failureCount: 0,
        totalTokens: 0,
        costUsd: 0,
        latencies: [],
      };
      bySourceMap.set(srcKey, sBucket);
    }
    sBucket.requests++;
    if (ev.success) sBucket.successCount++;
    else sBucket.failureCount++;
    sBucket.totalTokens += ev.totalTokens;
    sBucket.costUsd += ev.costUsd;
    if (ev.latencyMs > 0) sBucket.latencies.push(ev.latencyMs);
  }

  const byModel: PersistedUsageModelRow[] = [];
  const summary: PersistedUsageProviderSummary[] = Array.from(byProvider.values())
    .map((p) => {
      const pSorted = [...p.latencies].sort((a, b) => a - b);
      const models = Array.from(p.models.values())
        .map((m) => {
          const mSorted = [...m.latencies].sort((a, b) => a - b);
          const avgL = m.latencies.length > 0 ? Math.round(m.latencies.reduce((s, v) => s + v, 0) / m.latencies.length) : null;
          const p95L = percentile(mSorted, 95);
          const errRate = m.requests > 0 ? Number(((m.failureCount / m.requests) * 100).toFixed(2)) : null;
          byModel.push({
            provider: p.provider,
            model: m.model,
            requests: m.requests,
            successCount: m.successCount,
            failureCount: m.failureCount,
            errorRatePct: errRate,
            promptTokens: m.promptTokens,
            completionTokens: m.completionTokens,
            totalTokens: m.totalTokens,
            costUsd: Number(m.costUsd.toFixed(6)),
            avgLatencyMs: avgL,
            p95LatencyMs: p95L,
          });
          return {
            model: m.model,
            requests: m.requests,
            totalTokens: m.totalTokens,
            costUsd: Number(m.costUsd.toFixed(6)),
            avgLatencyMs: avgL,
            errorRatePct: errRate,
          };
        })
        .sort((a, b) => b.requests - a.requests);

      return {
        provider: p.provider,
        requests: p.requests,
        promptTokens: p.promptTokens,
        completionTokens: p.completionTokens,
        totalTokens: p.totalTokens,
        costUsd: Number(p.costUsd.toFixed(6)),
        successCount: p.successCount,
        failureCount: p.failureCount,
        errorRatePct: p.requests > 0 ? Number(((p.failureCount / p.requests) * 100).toFixed(2)) : null,
        avgLatencyMs:
          pSorted.length > 0
            ? Math.round(pSorted.reduce((s, v) => s + v, 0) / pSorted.length)
            : null,
        models,
      };
    })
    .sort((a, b) => b.requests - a.requests);

  byModel.sort((a, b) => b.requests - a.requests);

  const bySource = Array.from(bySourceMap.values())
    .map((s) => ({
      source: s.source,
      requests: s.requests,
      successCount: s.successCount,
      failureCount: s.failureCount,
      totalTokens: s.totalTokens,
      costUsd: Number(s.costUsd.toFixed(6)),
      avgLatencyMs:
        s.latencies.length > 0
          ? Math.round(s.latencies.reduce((acc, v) => acc + v, 0) / s.latencies.length)
          : null,
    }))
    .sort((a, b) => b.requests - a.requests);

  const sortedLatencies = [...allLatencies].sort((a, b) => a - b);
  const requests = events.length;
  const recentLimit = Math.min(Math.max(params.limit ?? 50, 1), 200);

  return {
    summary,
    byModel,
    bySource,
    recent: events.slice(0, recentLimit).map((ev) => ({
      id: ev.id,
      timestamp: ev.createdAt.toISOString(),
      provider: ev.provider as ProviderId,
      model: ev.model,
      promptTokens: ev.promptTokens,
      completionTokens: ev.completionTokens,
      totalTokens: ev.totalTokens,
      costUsd: Number(ev.costUsd.toFixed(6)),
      success: ev.success,
      latencyMs: ev.latencyMs,
      category: (ev.category as UsageRecord["category"]) ?? undefined,
      organizationId: ev.organizationId ?? undefined,
      userId: ev.userId ?? undefined,
      source: ev.source,
      errorMessage: ev.errorMessage ?? undefined,
    })),
    totals: {
      requests,
      promptTokens,
      completionTokens,
      totalTokens,
      costUsd: Number(costUsd.toFixed(6)),
      successCount,
      failureCount,
      avgLatencyMs:
        sortedLatencies.length > 0
          ? Math.round(sortedLatencies.reduce((s, v) => s + v, 0) / sortedLatencies.length)
          : null,
      p50LatencyMs: percentile(sortedLatencies, 50),
      p95LatencyMs: percentile(sortedLatencies, 95),
      errorRatePct: requests > 0 ? Number(((failureCount / requests) * 100).toFixed(2)) : null,
      avgTokensPerRequest: requests > 0 ? Math.round(totalTokens / requests) : null,
    },
    pricingAssumptions: getPricingAssumptions(),
  };
}

class DatabaseBackedUsageStore implements UsageStore {
  private cache: UsageRecord[] = [];

  record(entry: UsageRecord): void {
    this.cache.push(entry);
    if (this.cache.length > MAX_CACHE_RECORDS) {
      this.cache = this.cache.slice(-MAX_CACHE_RECORDS);
    }
    void trackUsageEvent(entry);
  }

  getSummary(): UsageSummary[] {
    const byProvider = new Map<ProviderId, UsageSummary>();

    for (const r of this.cache) {
      let summary = byProvider.get(r.provider);
      if (!summary) {
        summary = {
          provider: r.provider,
          requests: 0,
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          costUsd: 0,
          successCount: 0,
          failureCount: 0,
          models: [],
        };
        byProvider.set(r.provider, summary);
      }

      summary.requests++;
      summary.promptTokens += r.promptTokens;
      summary.completionTokens += r.completionTokens;
      summary.totalTokens += r.totalTokens;
      summary.costUsd += r.costUsd;
      if (r.success) summary.successCount++;
      else summary.failureCount++;

      let modelStat = summary.models.find((m) => m.model === r.model);
      if (!modelStat) {
        modelStat = { model: r.model, requests: 0, totalTokens: 0 };
        summary.models.push(modelStat);
      }
      modelStat.requests++;
      modelStat.totalTokens += r.totalTokens;
    }

    return Array.from(byProvider.values()).sort((a, b) => b.requests - a.requests);
  }

  getRecent(limit = 50): UsageRecord[] {
    return this.cache.slice(-limit).reverse();
  }

  clear(): void {
    this.cache = [];
  }
}

let store: UsageStore | null = null;

export function getUsageStore(): UsageStore {
  if (!store) store = new DatabaseBackedUsageStore();
  return store;
}

/** Allow tests or custom telemetry backends to override the store. */
export function setUsageStore(s: UsageStore): void {
  store = s;
}
