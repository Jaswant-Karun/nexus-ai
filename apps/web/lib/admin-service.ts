import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/lib/generated/prisma/client";

export interface ClusterSettingsValue {
  maintenanceMode: boolean;
  globalRateLimitPerMin: number;
  maxUploadSizeMb: number;
  sessionTtlMinutes: number;
  auditRetentionDays: number;
  requireEmailVerification: boolean;
  enforce2faForAdmins: boolean;
}

export interface AiProviderConfigValue {
  primaryProvider: string;
  fallbackProviders: string[];
  defaultTemperature: number;
  maxTokensLimit: number;
  disabledProviders: string[];
  disabledModels: string[];
}

export interface BillingPlanSpec {
  id: "FREE" | "PRO" | "ENTERPRISE";
  name: string;
  monthlyPriceUsd: number;
  maxSeats: number;
  maxStorageGb: number;
  monthlyTokenQuota: number;
  monthlyWorkflowQuota: number;
  features: string[];
}

export interface RolePermissionSpec {
  role: "ADMIN" | "MEMBER" | "GUEST" | "SYSTEM";
  description: string;
  immutable?: boolean;
  permissions: string[];
}

export const ALL_PLATFORM_PERMISSIONS = [
  "admin:access",
  "users:read",
  "users:manage",
  "roles:manage",
  "organizations:manage",
  "billing:manage",
  "agents:read",
  "agents:run",
  "agents:manage",
  "models:configure",
  "prompts:manage",
  "workflows:read",
  "workflows:execute",
  "workflows:manage",
  "knowledge:read",
  "knowledge:write",
  "audit:read",
  "security:manage",
  "features:manage",
  "settings:manage",
] as const;

export const DEFAULT_CLUSTER_SETTINGS: ClusterSettingsValue = {
  maintenanceMode: false,
  globalRateLimitPerMin: 1000,
  maxUploadSizeMb: 50,
  sessionTtlMinutes: 1440,
  auditRetentionDays: 90,
  requireEmailVerification: false,
  enforce2faForAdmins: false,
};

export const DEFAULT_AI_PROVIDER_CONFIG: AiProviderConfigValue = {
  primaryProvider: (process.env.AI_PRIMARY_PROVIDER ?? "gemini").toLowerCase(),
  fallbackProviders: ["anthropic", "openai", "deepseek", "grok", "ollama"],
  defaultTemperature: 0.3,
  maxTokensLimit: 8192,
  disabledProviders: [],
  disabledModels: [],
};

export const DEFAULT_BILLING_PLANS: BillingPlanSpec[] = [
  {
    id: "FREE",
    name: "Starter Free",
    monthlyPriceUsd: 0,
    maxSeats: 5,
    maxStorageGb: 1,
    monthlyTokenQuota: 100_000,
    monthlyWorkflowQuota: 100,
    features: ["Multi-model routing", "Core 13 agents", "PostgreSQL RAG"],
  },
  {
    id: "PRO",
    name: "Professional",
    monthlyPriceUsd: 49,
    maxSeats: 25,
    maxStorageGb: 25,
    monthlyTokenQuota: 5_000_000,
    monthlyWorkflowQuota: 2_500,
    features: ["AWSE orchestration", "Scheduled DAG pipelines", "Qdrant semantic search", "Priority audit export"],
  },
  {
    id: "ENTERPRISE",
    name: "Enterprise Cluster",
    monthlyPriceUsd: 299,
    maxSeats: 250,
    maxStorageGb: 250,
    monthlyTokenQuota: 50_000_000,
    monthlyWorkflowQuota: 25_000,
    features: ["Multi-tenant org isolation", "RBAC & 2FA enforcement", "Custom guardrail prompts", "Cluster telemetry"],
  },
];

export const DEFAULT_RBAC_MATRIX: RolePermissionSpec[] = [
  {
    role: "ADMIN",
    description: "Organization & cluster administrator with full configuration and RBAC governance.",
    permissions: [...ALL_PLATFORM_PERMISSIONS],
  },
  {
    role: "MEMBER",
    description: "Standard workspace builder with chat, agent execution, workflow authoring, and RAG access.",
    permissions: [
      "agents:read",
      "agents:run",
      "workflows:read",
      "workflows:execute",
      "workflows:manage",
      "knowledge:read",
      "knowledge:write",
    ],
  },
  {
    role: "GUEST",
    description: "Read-only observer restricted to inspecting agents, workflows, and indexed knowledge.",
    permissions: ["agents:read", "workflows:read", "knowledge:read"],
  },
  {
    role: "SYSTEM",
    description: "Internal automated service identity reserved for platform orchestration.",
    immutable: true,
    permissions: [...ALL_PLATFORM_PERMISSIONS],
  },
];

export const DEFAULT_FEATURE_FLAGS = [
  {
    key: "awse_orchestration",
    name: "Adaptive Workflow Synthesis (AWSE)",
    description: "Enable automated intent analysis, DAG planning, and multi-agent debate pipelines.",
    category: "ai",
    enabled: true,
    rolloutPct: 100,
  },
  {
    key: "multi_agent_qc",
    name: "Critic & Validator QC Layer",
    description: "Run automated Critic and Validator verification before finalizing workflow outputs.",
    category: "ai",
    enabled: true,
    rolloutPct: 100,
  },
  {
    key: "rag_document_pipeline",
    name: "Document Intelligence & RAG",
    description: "Allow automated chunking, OCR, and Qdrant/PostgreSQL hybrid retrieval.",
    category: "storage",
    enabled: true,
    rolloutPct: 100,
  },
  {
    key: "external_web_search",
    name: "External Web Search Adapters",
    description: "Permit Search and Research agents to query configured web search providers.",
    category: "ai",
    enabled: true,
    rolloutPct: 100,
  },
  {
    key: "n8n_workflow_bridge",
    name: "External n8n Automation Bridge",
    description: "Allow workflow triggers and actions to bridge with n8n webhooks.",
    category: "workflow",
    enabled: true,
    rolloutPct: 100,
  },
  {
    key: "local_ollama_fallback",
    name: "Local Ollama Inference Fallback",
    description: "Use local Ollama runtime when cloud provider keys are absent or degraded.",
    category: "ai",
    enabled: true,
    rolloutPct: 100,
  },
  {
    key: "self_service_signup",
    name: "Self-Service Registration",
    description: "Allow new users to create organizations and accounts from /register.",
    category: "security",
    enabled: true,
    rolloutPct: 100,
  },
  {
    key: "audit_log_streaming",
    name: "Strict Security Audit Logging",
    description: "Persist detailed RBAC, token, login, and admin configuration change trails.",
    category: "security",
    enabled: true,
    rolloutPct: 100,
  },
] as const;

export const DEFAULT_ADMIN_PROMPTS = [
  {
    slug: "safety-pii-redaction",
    name: "Safety & PII Redaction Guardrail",
    scope: "GLOBAL",
    category: "SAFETY",
    enforcement: "STRICT",
    content:
      "Never expose API keys, credentials, access tokens, password hashes, or sensitive personal identifiers in responses or logs.",
    enabled: true,
  },
  {
    slug: "citation-evidence-grounding",
    name: "Evidence & Citation Grounding Standard",
    scope: "RAG",
    category: "GUARDRAIL",
    enforcement: "STRICT",
    content:
      "Ground factual claims in retrieved workspace chunks or verified search results. Do not fabricate URLs, DOIs, or unavailable telemetry.",
    enabled: true,
  },
  {
    slug: "workflow-concise-explainability",
    name: "Workflow Decision Explainability",
    scope: "WORKFLOW",
    category: "SYSTEM",
    enforcement: "ADVISORY",
    content:
      "Summarize rationale, decision factors, assumptions, and validation outcomes clearly without dumping private chain-of-thought.",
    enabled: true,
  },
] as const;

const SENSITIVE_KEY_PATTERN =
  /^(password|passwordhash|secret|token|refreshtoken|tokenhash|apikey|api_key|authorization|cookie|privatekey|encryptionkey)$/i;

export function sanitizeForAdminOutput(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((v) => sanitizeForAdminOutput(v));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = sanitizeForAdminOutput(v);
      }
    }
    return out;
  }
  if (typeof value === "string") {
    return value
      .replace(/(sk-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{16,}|nx_tok_[A-Za-z0-9_]+|nx_rt_[A-Za-z0-9_]+)/g, "[REDACTED]");
  }
  return value;
}

export async function getOrSeedPlatformSetting<T>(
  key: string,
  category: string,
  defaultValue: T,
): Promise<T> {
  const existing = await prisma.adminPlatformSetting.findUnique({ where: { key } });
  if (existing) {
    return existing.value as unknown as T;
  }
  const created = await prisma.adminPlatformSetting.upsert({
    where: { key },
    create: {
      key,
      category,
      value: defaultValue as unknown as Prisma.InputJsonValue,
    },
    update: {},
  });
  return created.value as unknown as T;
}

export async function ensureFeatureFlagsSeeded(organizationId: string) {
  const existing = await prisma.featureFlag.findMany({
    where: { organizationId },
    orderBy: [{ category: "asc" }, { key: "asc" }],
  });
  if (existing.length > 0) return existing;

  await prisma.featureFlag.createMany({
    data: DEFAULT_FEATURE_FLAGS.map((f) => ({
      organizationId,
      key: f.key,
      name: f.name,
      description: f.description,
      category: f.category,
      enabled: f.enabled,
      rolloutPct: f.rolloutPct,
    })),
    skipDuplicates: true,
  });

  return prisma.featureFlag.findMany({
    where: { organizationId },
    orderBy: [{ category: "asc" }, { key: "asc" }],
  });
}

export async function ensureAdminPromptsSeeded(organizationId: string) {
  const existing = await prisma.adminPrompt.findMany({
    where: { organizationId },
    orderBy: { createdAt: "asc" },
  });
  if (existing.length > 0) return existing;

  await prisma.adminPrompt.createMany({
    data: DEFAULT_ADMIN_PROMPTS.map((p) => ({
      organizationId,
      slug: p.slug,
      name: p.name,
      scope: p.scope,
      category: p.category,
      enforcement: p.enforcement,
      content: p.content,
      enabled: p.enabled,
      version: 1,
    })),
    skipDuplicates: true,
  });

  return prisma.adminPrompt.findMany({
    where: { organizationId },
    orderBy: { createdAt: "asc" },
  });
}
