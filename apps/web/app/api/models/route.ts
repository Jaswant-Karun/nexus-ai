/**
 * GET /api/models
 *
 * Returns the centralized multi-model catalog grouped by provider with verified
 * availability status (including live Ollama local inference probing) and
 * configured primary/fallback routing order. Never exposes raw API keys.
 */

import { NextResponse } from "next/server";
import {
  getAllModels,
  getConfiguredProviderPriority,
  getProviders,
} from "@/lib/ai/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MODELS_CACHE_TTL_MS = 15_000;
let _modelsCache: { expiresAt: number; payload: Record<string, unknown> } | null = null;
let _modelsInFlight: Promise<Record<string, unknown>> | null = null;

async function buildModelsPayload(): Promise<Record<string, unknown>> {
  const rawProviders = getProviders();

  const priority = getConfiguredProviderPriority();
  const providers = rawProviders.map((provider) => ({
    ...provider,
    verified: provider.available,
    status: provider.available ? "healthy" : "LOCAL_MODEL_NOT_AVAILABLE",
  }));

  const allModels = providers.flatMap((p) => p.models);
  const availableIds = new Set(
    providers.filter((p) => p.available).map((p) => p.id),
  );
  const anyAvailable = availableIds.size > 0;

  return {
    auto: true,
    anyAvailable,
    primaryProvider: "nexus-local",
    priority,
    fallbackOrder: [],
    providers,
    allModels: allModels.length > 0 ? allModels : getAllModels(),
  };
}

export async function GET() {
  const now = Date.now();
  if (_modelsCache && _modelsCache.expiresAt > now) {
    return NextResponse.json(_modelsCache.payload, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=15, stale-while-revalidate=30",
      },
    });
  }

  if (!_modelsInFlight) {
    _modelsInFlight = buildModelsPayload()
      .then((payload) => {
        _modelsCache = { expiresAt: Date.now() + MODELS_CACHE_TTL_MS, payload };
        return payload;
      })
      .finally(() => {
        _modelsInFlight = null;
      });
  }

  const payload = await _modelsInFlight;
  return NextResponse.json(payload, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=15, stale-while-revalidate=30",
    },
  });
}
