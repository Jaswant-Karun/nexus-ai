/**
 * NEXUS AI — Local Model Catalog & Configuration (Milestone 2: zero external API keys)
 */

import type { ModelDef, ProviderId, ProviderInfo } from "./types";

export interface ProviderConfig {
  id: ProviderId;
  name: string;
  envKey: string;
  baseUrl: string;
  models: ModelDef[];
}

function model(
  id: string,
  name: string,
  provider: ProviderId,
  apiModel: string,
  contextWindow: number,
  capabilities: string[],
  tier: ModelDef["tier"],
): ModelDef {
  return {
    id,
    name,
    provider,
    apiModel,
    contextWindow,
    costPer1kIn: 0,
    costPer1kOut: 0,
    capabilities,
    tier,
  };
}

export const PROVIDER_CONFIGS: ProviderConfig[] = [
  {
    id: "nexus-local",
    name: "NEXUS Local Model Engine",
    envKey: "NEXUS_DEFAULT_LOCAL_MODEL",
    baseUrl: "local://nexus-engine",
    models: [
      model(
        "nexus-local-llm",
        "NEXUS Local LLM",
        "nexus-local",
        process.env.NEXUS_DEFAULT_LOCAL_MODEL ?? "nexus-local-llm",
        8_192,
        ["chat", "reasoning", "planning", "json"],
        "local",
      ),
    ],
  },
];

function isProviderConfigured(_p: ProviderConfig): boolean {
  // Local engine availability is verified in Milestone 3 via AI_SERVICE_URL.
  return false;
}

export function getProviders(): ProviderInfo[] {
  return PROVIDER_CONFIGS.map((p) => ({
    id: p.id,
    name: p.name,
    envKey: p.envKey,
    baseUrl: p.baseUrl,
    available: isProviderConfigured(p),
    requiresApiKey: false,
    models: p.models.map((m) => ({ ...m, supportsJson: true, supportsStreaming: true })),
  }));
}

export function getConfiguredProviderPriority(): ProviderId[] {
  return ["nexus-local"];
}

export function getAllModels(): ModelDef[] {
  return PROVIDER_CONFIGS.flatMap((p) => p.models);
}

export function getModel(id: string): ModelDef | undefined {
  const all = getAllModels();
  return (
    all.find((m) => m.id === id) ??
    all.find((m) => m.apiModel === id) ??
    all.find((m) => m.id.toLowerCase() === id.toLowerCase()) ??
    all.find((m) => m.apiModel.toLowerCase() === id.toLowerCase())
  );
}

export function getProviderConfig(id: ProviderId): ProviderConfig | undefined {
  return PROVIDER_CONFIGS.find((p) => p.id === id);
}

export function getProviderForModel(modelId: string): ProviderConfig | undefined {
  const m = getModel(modelId);
  return m ? getProviderConfig(m.provider) : undefined;
}

export function getApiKey(_provider: ProviderId): string | undefined {
  return undefined;
}

export function getAvailableModels(): ModelDef[] {
  return getAllModels().filter((m) => {
    const p = getProviderConfig(m.provider);
    return p ? isProviderConfigured(p) : false;
  });
}
