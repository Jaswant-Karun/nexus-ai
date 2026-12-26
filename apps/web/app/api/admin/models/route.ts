/**
 * GET /api/admin/models
 *
 * Admin-only endpoint returning live provider verification, model capability
 * metadata, routing priority, and token/cost usage analytics. Never exposes API keys.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/lib/generated/prisma/client";
import {
  getConfiguredProviderPriority,
  getProviders,
} from "@/lib/ai/config";
import { queryUsageAnalytics } from "@/lib/ai/usage";
import {
  DEFAULT_AI_PROVIDER_CONFIG,
  getOrSeedPlatformSetting,
  type AiProviderConfigValue,
} from "@/lib/admin-service";
import { logSecurityEvent } from "@/lib/audit";
import { getClientContext } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ENV_KEY_MASKED_HINT = "Configured via server environment (secret hidden)";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const rawProviders = getProviders();

  const priority = getConfiguredProviderPriority();
  const providers = rawProviders.map((p) => ({
    id: p.id,
    name: p.name,
    envKey: p.envKey,
    baseUrl: p.baseUrl,
    requiresApiKey: false,
    configured: true,
    available: p.available,
    verified: p.available,
    status: p.available ? "healthy" : "unavailable",
    latencyMs: null,
    credentialStatus: p.available
      ? "Local NEXUS Engine active"
      : "LOCAL_MODEL_NOT_AVAILABLE (Milestone 3)",
    models: p.models,
  }));

  const [persistedUsage, savedConfig] = await Promise.all([
    queryUsageAnalytics({ limit: 50 }),
    getOrSeedPlatformSetting<AiProviderConfigValue>(
      "ai_provider_config",
      "ai",
      DEFAULT_AI_PROVIDER_CONFIG,
    ),
  ]);

  return NextResponse.json(
    {
      success: true,
      data: {
        primaryProvider: "nexus-local",
        fallbackProviders: [],
        priority,
        anyAvailable: providers.some((p) => p.available),
        config: savedConfig,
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

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;
  const { ipAddress, userAgent } = getClientContext(req);

  const body = (await req.json().catch(() => null)) as Partial<AiProviderConfigValue> | null;
  if (!body) {
    return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const current = await getOrSeedPlatformSetting<AiProviderConfigValue>(
    "ai_provider_config",
    "ai",
    DEFAULT_AI_PROVIDER_CONFIG,
  );

  const allowedProviders = new Set(["gemini", "openai", "anthropic", "grok", "deepseek", "ollama"]);
  const nextPrimary =
    typeof body.primaryProvider === "string" && allowedProviders.has(body.primaryProvider.toLowerCase())
      ? body.primaryProvider.toLowerCase()
      : current.primaryProvider;

  const nextFallbacks = Array.isArray(body.fallbackProviders)
    ? body.fallbackProviders
        .map((p) => String(p).toLowerCase())
        .filter((p) => allowedProviders.has(p) && p !== nextPrimary)
    : current.fallbackProviders;

  const nextTemp =
    typeof body.defaultTemperature === "number" && Number.isFinite(body.defaultTemperature)
      ? Math.min(2, Math.max(0, Number(body.defaultTemperature.toFixed(2))))
      : current.defaultTemperature;

  const nextMaxTokens =
    typeof body.maxTokensLimit === "number" && Number.isFinite(body.maxTokensLimit)
      ? Math.min(128_000, Math.max(128, Math.round(body.maxTokensLimit)))
      : current.maxTokensLimit;

  const nextDisabledProviders = Array.isArray(body.disabledProviders)
    ? body.disabledProviders.map((p) => String(p).toLowerCase()).filter((p) => allowedProviders.has(p))
    : current.disabledProviders;

  const nextDisabledModels = Array.isArray(body.disabledModels)
    ? body.disabledModels.map((m) => String(m).trim()).filter(Boolean)
    : current.disabledModels;

  const nextValue: AiProviderConfigValue = {
    primaryProvider: nextPrimary,
    fallbackProviders: nextFallbacks,
    defaultTemperature: nextTemp,
    maxTokensLimit: nextMaxTokens,
    disabledProviders: nextDisabledProviders,
    disabledModels: nextDisabledModels,
  };

  await prisma.adminPlatformSetting.upsert({
    where: { key: "ai_provider_config" },
    create: {
      key: "ai_provider_config",
      category: "ai",
      value: nextValue as unknown as Prisma.InputJsonValue,
      updatedById: auth.user.sub,
    },
    update: {
      value: nextValue as unknown as Prisma.InputJsonValue,
      updatedById: auth.user.sub,
    },
  });

  await logSecurityEvent({
    userId: auth.user.sub,
    organizationId: auth.user.orgId,
    email: auth.user.email,
    event: "admin.model_config_updated",
    ipAddress,
    userAgent,
    metadata: {
      primaryProvider: nextPrimary,
      fallbackProviders: nextFallbacks,
      defaultTemperature: nextTemp,
      maxTokensLimit: nextMaxTokens,
    },
  });

  return NextResponse.json({ success: true, data: nextValue });
}
