/**
 * GET /api/admin/models
 *
 * Admin-only endpoint returning live provider verification, model capability
 * metadata, routing priority, and token/cost usage analytics. Never exposes API keys.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import {
  getConfiguredProviderPriority,
  getProviders,
} from "@/lib/ai/config";
import { probeOllamaHealth } from "@/lib/ai/providers/ollama";
import { queryUsageAnalytics } from "@/lib/ai/usage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ENV_KEY_MASKED_HINT = "Configured via server environment (secret hidden)";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const [rawProviders, ollamaProbe] = await Promise.all([
    Promise.resolve(getProviders()),
    probeOllamaHealth(),
  ]);

  const priority = getConfiguredProviderPriority();
  const providers = rawProviders.map((p) => {
    if (p.id === "ollama") {
      const disabled =
        process.env.OLLAMA_DISABLED === "true" || process.env.OLLAMA_DISABLED === "1";
      const enabledFlag =
        process.env.OLLAMA_ENABLED === "true" || process.env.OLLAMA_ENABLED === "1";
      const available = !disabled && ollamaProbe.available;
      return {
        id: p.id,
        name: p.name,
        envKey: p.envKey,
        baseUrl: p.baseUrl,
        requiresApiKey: false,
        configured: !disabled && (enabledFlag || ollamaProbe.available),
        available,
        verified: ollamaProbe.available,
        status: disabled
          ? "disabled"
          : ollamaProbe.available
            ? "healthy"
            : "unreachable",
        latencyMs: ollamaProbe.latencyMs,
        credentialStatus: disabled
          ? "Disabled (OLLAMA_DISABLED=true)"
          : ollamaProbe.available
            ? `Local daemon reachable (${ollamaProbe.models.length} model(s))`
            : ollamaProbe.error || "Local daemon not reachable",
        models: p.models,
      };
    }

    const configured = Boolean(process.env[p.envKey]?.trim());
    return {
      id: p.id,
      name: p.name,
      envKey: p.envKey,
      baseUrl: p.baseUrl,
      requiresApiKey: true,
      configured,
      available: configured,
      verified: configured,
      status: configured ? "configured" : "unconfigured",
      latencyMs: null,
      credentialStatus: configured ? ENV_KEY_MASKED_HINT : `Missing ${p.envKey}`,
      models: p.models,
    };
  });

  const persistedUsage = await queryUsageAnalytics({ limit: 50 });

  return NextResponse.json(
    {
      success: true,
      data: {
        primaryProvider: priority[0] ?? "gemini",
        fallbackProviders: priority.slice(1),
        priority,
        anyAvailable: providers.some((p) => p.available),
        providers,
        usage: {
          summary: persistedUsage.summary,
          byModel: persistedUsage.byModel,
          recent: persistedUsage.recent,
          totals: persistedUsage.totals,
          pricingAssumptions: persistedUsage.pricingAssumptions,
        },
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
