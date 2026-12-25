/**
 * NEXUS AI — Multi-Model Layer: Core Type Definitions
 *
 * These types are shared across all providers, the router, the fallback
 * engine, and the usage tracker so the entire system speaks one language.
 */

// ─── Messages ─────────────────────────────────────────────────────────────────

export type Role = "system" | "user" | "assistant" | "tool";

export interface ChatMessage {
  role: Role;
  content: string;
  /** Used for tool-result messages (role: "tool"). */
  name?: string;
  toolCallId?: string;
}

// ─── Tools / Function Calling ─────────────────────────────────────────────────

export interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>; // JSON Schema
  };
}

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

// ─── Token Usage & Cost ───────────────────────────────────────────────────────

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface UsageContext {
  organizationId?: string;
  userId?: string;
  source?: string;
  metadata?: Record<string, unknown>;
}

// ─── Request / Response ───────────────────────────────────────────────────────

export interface ChatRequest {
  /** Model id from the catalog, or "auto" for Nexus Auto routing. */
  model: string;
  /** Persist this request in an authenticated conversation. */
  conversationId?: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  responseFormat?: "text" | "json";
  timeoutMs?: number;
  tools?: ToolDefinition[];
  stream?: boolean;
  systemPrompt?: string;
  attachments?: Array<{
    id?: string;
    name: string;
    mimeType?: string;
    sizeBytes?: number;
    excerpt?: string;
    storageUrl?: string;
  }>;
  useMemory?: boolean;
  useRetrieval?: boolean;
  retryOfMessageId?: string;
  /** Attribution context for persistent AI usage analytics. */
  usageContext?: UsageContext;
}

export interface ChatResponse {
  content: string;
  /** The actual model id that produced the response. */
  model: string;
  provider: ProviderId;
  usage: TokenUsage;
  toolCalls?: ToolCall[];
  finishReason?: string;
  /** Set when Nexus Auto routing was used. */
  routedCategory?: TaskCategory;
  routedReason?: string;
  /** Whether a fallback model was used (primary failed). */
  fellBack?: boolean;
  latencyMs: number;
}

// ─── Providers & Models ────────────────────────────────────────────────────────

export type ProviderId = "openai" | "anthropic" | "gemini" | "grok" | "deepseek" | "ollama";

export type ModelTier = "flagship" | "fast" | "reasoning" | "local";

export interface ModelDef {
  /** Stable id used in the UI and API, e.g. "gpt-5". */
  id: string;
  /** Display name, e.g. "GPT-5". */
  name: string;
  provider: ProviderId;
  /** The exact model string sent to the provider API (configurable via env). */
  apiModel: string;
  contextWindow: number; // tokens
  costPer1kIn: number; // USD
  costPer1kOut: number; // USD
  capabilities: string[];
  tier: ModelTier;
  supportsJson?: boolean;
  supportsStreaming?: boolean;
}

export interface ProviderInfo {
  id: ProviderId;
  name: string;
  envKey: string;
  baseUrl: string;
  /** true when credentials or verified local runtime are present. */
  available: boolean;
  requiresApiKey?: boolean;
  models: ModelDef[];
}

// ─── Nexus Auto Router ────────────────────────────────────────────────────────

export type TaskCategory =
  | "coding"
  | "realtime"
  | "longcontext"
  | "reasoning"
  | "creative"
  | "general";

export interface RouteDecision {
  category: TaskCategory;
  reason: string;
  /** Ordered list of model ids to try (primary first, then fallbacks). */
  modelChain: string[];
}

// ─── Usage Tracking ───────────────────────────────────────────────────────────

export interface UsageRecord {
  timestamp: string;
  provider: ProviderId;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  success: boolean;
  latencyMs: number;
  category?: TaskCategory;
  organizationId?: string;
  userId?: string;
  source?: string;
  errorMessage?: string;
  metadata?: Record<string, unknown>;
}

export interface UsageSummary {
  provider: ProviderId;
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  successCount: number;
  failureCount: number;
  models: { model: string; requests: number; totalTokens: number }[];
}

// ─── Streaming ─────────────────────────────────────────────────────────────────

export type StreamChunk =
  | { type: "delta"; content: string }
  | { type: "status"; status: string }
  | {
      type: "citations";
      citations: Array<{
        id: string;
        sourceType: "attachment" | "knowledge" | "memory" | "vector";
        title: string;
        snippet: string;
        score?: number;
        url?: string;
      }>;
    }
  | { type: "toolCall"; toolCall: ToolCall }
  | {
      type: "done";
      usage?: TokenUsage;
      finishReason?: string;
      model?: string;
      provider?: ProviderId;
      fellBack?: boolean;
      userMessageId?: string;
      assistantMessageId?: string;
      conversationTitle?: string;
      tokenBudget?: {
        estimatedInputTokens: number;
        contextWindow: number;
        budgetLimit: number;
        historyIncludedCount: number;
        historyOmittedCount: number;
      };
    }
  | { type: "error"; error: string; status?: number; reason?: string };
