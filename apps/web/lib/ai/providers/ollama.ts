/**
 * NEXUS AI — Ollama Local Inference Provider
 * Uses Ollama's OpenAI-compatible /v1/chat/completions API plus /api/tags health probing.
 */

import type { ProviderId } from "../types";
import { OpenAICompatibleProvider } from "./openai-compatible";

export async function probeOllamaHealth(): Promise<{
  available: boolean;
  latencyMs: number;
  models: string[];
  error?: string;
}> {
  if (process.env.OLLAMA_DISABLED === "true" || process.env.OLLAMA_DISABLED === "1") {
    return { available: false, latencyMs: 0, models: [], error: "Disabled via OLLAMA_DISABLED" };
  }
  const rootUrl = (process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434").replace(/\/$/, "");
  const started = Date.now();
  try {
    const res = await fetch(`${rootUrl}/api/tags`, { signal: AbortSignal.timeout(2000) });
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      return { available: false, latencyMs, models: [], error: `Ollama HTTP ${res.status}` };
    }
    const data = (await res.json().catch(() => ({}))) as { models?: Array<{ name?: string }> };
    const models = (data.models ?? []).map((m) => m.name ?? "").filter(Boolean);
    return { available: true, latencyMs, models };
  } catch (err) {
    return {
      available: false,
      latencyMs: Date.now() - started,
      models: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export class OllamaProvider extends OpenAICompatibleProvider {
  readonly id: ProviderId = "ollama";
  readonly name = "Ollama Local";

  protected get apiKey(): string {
    return process.env.OLLAMA_API_KEY?.trim() || "";
  }

  protected get rootUrl(): string {
    return (process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434").replace(/\/$/, "");
  }

  protected get baseUrl(): string {
    return `${this.rootUrl}/v1`;
  }

  override get available(): boolean {
    if (process.env.OLLAMA_DISABLED === "true" || process.env.OLLAMA_DISABLED === "1") {
      return false;
    }
    return process.env.OLLAMA_ENABLED === "true" || process.env.OLLAMA_ENABLED === "1";
  }

  protected override headers(): Record<string, string> {
    return {
      "Content-Type": "application/json",
      ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
    };
  }
}
