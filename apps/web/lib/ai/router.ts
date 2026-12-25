/**
 * NEXUS AI — Nexus Auto Router
 *
 * Intelligent model routing that classifies the user's task and selects the
 * best model for the job — no manual model picking required.
 *
 *   ┌─────────┐     ┌──────────────┐     ┌────────────────────┐
 *   │  User   │ ──▶ │ Nexus Router │ ──▶ │ Best Model + Chain │
 *   └─────────┘     └──────────────┘     └────────────────────┘
 *
 * Classification is heuristic-based (keyword + input-size detection) so it is
 * instant and free — no extra LLM call needed to pick a model.
 *
 * Examples:
 *   "Write a Java program..."    → coding     → Claude / GPT-5
 *   "Latest AI news"             → realtime   → Grok (web-enabled)
 *   "Analyze this 100-page doc"  → longcontext → Gemini Pro / Claude
 */

import type { ChatMessage, ProviderId, RouteDecision, TaskCategory } from "./types";
import { getAvailableModels, getConfiguredProviderPriority, getModel } from "./config";

// ─── Category → preferred model chain ─────────────────────────────────────────
// primary first, then fallbacks. The router filters this to verified available models
// and respects AI_PRIMARY_PROVIDER / AI_FALLBACK_PROVIDERS overrides.

const ROUTE_MAP: Record<TaskCategory, { primary: string; fallbacks: string[] }> = {
  // Ultra-capable code synthesis with multi-model fallbacks
  coding: {
    primary: "gemini-2.5-pro",
    fallbacks: ["claude-sonnet", "gpt-5", "deepseek-reasoner", "llama3.2"],
  },
  // Real-time & fast web information
  realtime: {
    primary: "gemini-2.5-flash",
    fallbacks: ["gemini-2.5-pro", "grok", "gpt-5", "llama3.2"],
  },
  // Massive 1M+ context window
  longcontext: {
    primary: "gemini-2.5-pro",
    fallbacks: ["claude-sonnet", "claude-opus", "gpt-5", "llama3.2"],
  },
  // Deep multi-step analytical reasoning
  reasoning: {
    primary: "gemini-2.5-pro",
    fallbacks: ["deepseek-reasoner", "claude-sonnet", "gpt-5", "llama3.2"],
  },
  // Creative writing & synthesis
  creative: {
    primary: "gemini-2.5-pro",
    fallbacks: ["claude-opus", "gpt-5", "claude-sonnet", "llama3.2"],
  },
  // Ultra-fast, cost-efficient default
  general: {
    primary: "gemini-2.5-flash",
    fallbacks: ["gpt-5-mini", "deepseek-chat", "claude-sonnet", "llama3.2"],
  },
};

// ─── Classification heuristics ──────────────────────────────────────────────────

const LONG_CONTEXT_THRESHOLD = 50_000; // ~12K tokens of combined input

interface Rule {
  category: TaskCategory;
  pattern: RegExp;
  label: string;
}

const RULES: Rule[] = [
  {
    category: "longcontext",
    pattern: /\b(analy[sz]e|summariz|review|process)\b.+\b(document|pdf|file|paper|article|report|chapter|book)\b/i,
    label: "Document-analysis request — routing to long-context model",
  },
  {
    category: "realtime",
    pattern: /\b(latest|news|current|today|recent|happening|now|up ?to ?date|real[- ]?time|breaking|trending)\b/i,
    label: "Current-information query — routing to web-enabled model",
  },
  {
    category: "coding",
    pattern: /\b(code|program|function|bug|debug|algorithm|class|component|api|sql|compile|stack ?trace|error|implement|refactor|script|typescript|python|java|javascript|react|node|rust|c\+\+|golang|kotlin|swift|html|css|regex)\b/i,
    label: "Coding task — routing to strong code model",
  },
  {
    category: "reasoning",
    pattern: /\b(math|calculate|prove|theorem|logic|step[- ]?by[- ]?step|reason|derive|equation|integral|derivative|proof|solve for|complexity|optimi[sz]e|analy[sz]e this)\b/i,
    label: "Reasoning task — routing to reasoning model",
  },
  {
    category: "creative",
    pattern: /\b(write|story|poem|creative|essay|article|blog|narrative|character|dialogue|screenplay|novel|fiction|song|lyrics)\b/i,
    label: "Creative task — routing to creative model",
  },
];

/**
 * Classify the user's task from the message history.
 * Returns the detected category and a human-readable reason.
 */
export function classifyTask(
  messages: ChatMessage[],
): { category: TaskCategory; reason: string } {
  // Find the most recent user message.
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  if (!lastUser) return { category: "general", reason: "No user message detected" };

  const text = lastUser.content;

  // Long-context: total input size exceeds threshold.
  const totalChars = messages.reduce((sum, m) => sum + m.content.length, 0);
  if (totalChars >= LONG_CONTEXT_THRESHOLD) {
    return {
      category: "longcontext",
      reason: `Large input (${totalChars.toLocaleString()} chars) — routing to long-context model`,
    };
  }

  // Apply heuristic rules in priority order.
  for (const rule of RULES) {
    if (rule.pattern.test(text)) {
      return { category: rule.category, reason: rule.label };
    }
  }

  return { category: "general", reason: "General query — routing to balanced default model" };
}

/**
 * Filter a model chain to only include models whose provider has an API key
 * configured.  If none are available, returns the full chain unchanged so the
 * orchestrator can produce a clear "no providers configured" error.
 */
function filterToAvailable(modelIds: string[]): { ids: string[]; availableCount: number } {
  const available = getAvailableModels();
  const availableSet = new Set(available.map((m) => m.id));
  const priority = getConfiguredProviderPriority();
  const hasExplicitPrimary = Boolean(process.env.AI_PRIMARY_PROVIDER?.trim());

  const combined = [...modelIds];
  for (const m of available) {
    if (!combined.includes(m.id)) combined.push(m.id);
  }

  let filtered = combined.filter((id) => availableSet.has(id));
  if (hasExplicitPrimary && filtered.length > 1) {
    const rank = new Map<ProviderId, number>(priority.map((p, idx) => [p, idx]));
    filtered = [...filtered].sort((a, b) => {
      const ma = getModel(a);
      const mb = getModel(b);
      return (rank.get(ma?.provider ?? "ollama") ?? 99) - (rank.get(mb?.provider ?? "ollama") ?? 99);
    });
  }

  return {
    ids: filtered.length ? filtered : modelIds,
    availableCount: filtered.length,
  };
}

/**
 * Given a chat request, produce a routing decision: the task category, the
 * reason, and an ordered model chain to try (primary first).
 */
export function routeTask(messages: ChatMessage[]): RouteDecision {
  const { category, reason } = classifyTask(messages);
  const routeEntry = ROUTE_MAP[category];
  const fullChain = [routeEntry.primary, ...routeEntry.fallbacks];

  const { ids, availableCount } = filterToAvailable(fullChain);

  // If no providers are configured, append a note in the reason.
  const finalReason =
    availableCount === 0
      ? `${reason} (⚠ No API keys configured — add provider keys to .env.local)`
      : reason;

  return {
    category,
    reason: finalReason,
    modelChain: ids,
  };
}

/**
 * Build a fallback chain for a specific (non-auto) model selection.
 * The selected model is primary, followed by other models from different
 * providers that make sense as fallbacks.
 */
export function buildFallbackChain(modelId: string): string[] {
  const selected = getModel(modelId);
  if (!selected) return [modelId];

  const available = getAvailableModels();
  if (available.length === 0) return [modelId];

  const chain: string[] = [modelId];
  const tierOrder: Record<string, number> = { flagship: 0, reasoning: 1, fast: 2, local: 3 };

  const candidates = available
    .filter((m) => m.id !== modelId && m.provider !== selected.provider)
    .sort((a, b) => {
      const aTier = a.tier === selected.tier ? -1 : (tierOrder[a.tier] ?? 9);
      const bTier = b.tier === selected.tier ? -1 : (tierOrder[b.tier] ?? 9);
      return aTier - bTier;
    });

  for (const c of candidates) {
    if (chain.length >= 4) break;
    chain.push(c.id);
  }

  return chain;
}

// ─── Hybrid Edge (Snapdragon NPU) vs Cloud Routing Evaluation ─────────────────

export type HybridExecutionTier =
  | "on_device_npu"
  | "on_device_cpu_fallback"
  | "hybrid_privacy_shield"
  | "cloud_orchestrator";

export interface HybridDeviceTelemetry {
  isSnapdragon?: boolean;
  npuAvailable?: boolean;
  totalRamMb?: number;
  preferEdge?: boolean;
  privacyShield?: boolean;
  offline?: boolean;
}

export interface HybridRouteEvaluation {
  recommendedTier: HybridExecutionTier;
  reason: string;
  edgeEligible: boolean;
  privacySignals: string[];
  redactedPrompt: string;
  redactionCount: number;
  recommendedEdgeModel: string;
  recommendedQualcommRuntime: string;
  estimatedEdgeRamMb: number;
  cloudRoute: RouteDecision;
}

const PII_PATTERNS: Array<{ label: string; regex: RegExp; replacement: string }> = [
  { label: "bearer_token", regex: /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, replacement: "Bearer [REDACTED_TOKEN]" },
  { label: "nexus_api_token", regex: /\bnx_(?:live|test|rt)_[A-Za-z0-9_-]{8,}\b/g, replacement: "[REDACTED_NEXUS_TOKEN]" },
  { label: "api_key", regex: /\b(?:sk-|AIza)[A-Za-z0-9_-]{12,}\b/g, replacement: "[REDACTED_API_KEY]" },
  { label: "email", regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, replacement: "[REDACTED_EMAIL]" },
  { label: "phone", regex: /(?<!\w)(?:\+?\d{1,3}[\s-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g, replacement: "[REDACTED_PHONE]" },
];

export function redactPromptPii(text: string): {
  redactedText: string;
  signals: string[];
  redactionCount: number;
} {
  let out = text;
  const signals = new Set<string>();
  let redactionCount = 0;

  for (const rule of PII_PATTERNS) {
    out = out.replace(rule.regex, () => {
      signals.add(rule.label);
      redactionCount++;
      return rule.replacement;
    });
  }
  return {
    redactedText: out,
    signals: Array.from(signals),
    redactionCount,
  };
}

export function evaluateHybridExecutionTarget(
  messages: ChatMessage[],
  device: HybridDeviceTelemetry = {},
): HybridRouteEvaluation {
  const cloudRoute = routeTask(messages);
  const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
  const totalChars = messages.reduce((sum, m) => sum + m.content.length, 0);
  const { redactedText, signals, redactionCount } = redactPromptPii(lastUser);

  const needsCloudComplexity =
    cloudRoute.category === "longcontext" ||
    cloudRoute.category === "realtime" ||
    totalChars > 6000 ||
    /\b(multi[- ]?agent|workflow|awse|deep research|analyze.*pdf|rag|knowledge graph)\b/i.test(lastUser);

  const edgeEligible =
    !needsCloudComplexity &&
    totalChars <= 3000 &&
    (cloudRoute.category === "general" ||
      cloudRoute.category === "reasoning" ||
      cloudRoute.category === "coding");

  const fits1B = (device.totalRamMb ?? 8192) >= 4096;
  const recommendedEdgeModel =
    (device.totalRamMb ?? 8192) >= 8192 && fits1B
      ? "Llama-3.2-3B-Instruct (W4A16)"
      : fits1B
        ? "Llama-3.2-1B-Instruct (W4A16)"
        : "NEXUS ML-Core (Deterministic CPU)";

  const recommendedQualcommRuntime = device.npuAvailable
    ? "Qualcomm Genie / QNN HTP (W4A16)"
    : device.isSnapdragon
      ? "ONNX Runtime CPU Fallback (QNN HTP + model bundle required for NPU)"
      : "CPU Fallback (No Snapdragon NPU detected)";

  let recommendedTier: HybridExecutionTier;
  let reason: string;

  if (device.offline || (device.preferEdge && edgeEligible)) {
    recommendedTier = device.npuAvailable ? "on_device_npu" : "on_device_cpu_fallback";
    reason = device.npuAvailable
      ? "Short, privacy-safe or offline-eligible query routed to verified Snapdragon Hexagon NPU runtime."
      : "Offline/edge preference active without provisioned NPU runtime; using verified CPU fallback.";
  } else if (edgeEligible && device.npuAvailable && !device.privacyShield) {
    recommendedTier = "on_device_npu";
    reason = "Lightweight query fits on-device W4A16 SLM budget with zero cloud latency or token cost.";
  } else if (redactionCount > 0 || device.privacyShield) {
    recommendedTier = "hybrid_privacy_shield";
    reason =
      redactionCount > 0
        ? `Detected ${redactionCount} sensitive item(s) (${signals.join(", ")}); scrub on-device before cloud escalation.`
        : "Privacy Shield enabled: perform on-device PII scrubbing and chunk pre-filtering before cloud orchestration.";
  } else {
    recommendedTier = "cloud_orchestrator";
    reason = needsCloudComplexity
      ? `Task requires ${cloudRoute.category} capability, RAG, or multi-agent orchestration on NEXUS Cloud.`
      : "Escalated to cloud model router because on-device NPU runtime is not provisioned.";
  }

  return {
    recommendedTier,
    reason,
    edgeEligible,
    privacySignals: signals,
    redactedPrompt: redactedText,
    redactionCount,
    recommendedEdgeModel,
    recommendedQualcommRuntime,
    estimatedEdgeRamMb: recommendedEdgeModel.includes("3B") ? 1950 : recommendedEdgeModel.includes("1B") ? 850 : 24,
    cloudRoute,
  };
}

