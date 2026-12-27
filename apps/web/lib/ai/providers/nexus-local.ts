import type { ChatRequest, ChatResponse, ProviderId, StreamChunk } from "../types";
import { ProviderError, wrapFetchError } from "../errors";
import { BaseProvider } from "./base";

function aiServiceUrl(): string {
  return (process.env.AI_SERVICE_URL ?? "http://127.0.0.1:8001").replace(/\/+$/, "");
}

export class NexusLocalProvider extends BaseProvider {
  readonly id: ProviderId = "nexus-local";
  readonly name = "NEXUS Local Model Engine";
  protected apiKey = "";
  protected baseUrl = "local://nexus-engine";

  override get available(): boolean {
    return process.env.NEXUS_LOCAL_DISABLED !== "true";
  }

  async chat(req: ChatRequest, model: string): Promise<ChatResponse> {
    const start = Date.now();
    let res: Response;
    try {
      res = await fetch(`${aiServiceUrl()}/api/v1/models/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: model || "nexus-local-llm",
          messages: req.messages,
          temperature: req.temperature ?? 0.4,
          max_tokens: req.maxTokens ?? 2048,
          ...(req.responseFormat ? { response_format: req.responseFormat } : {}),
        }),
        signal: AbortSignal.timeout(req.timeoutMs ?? 60000),
      });
    } catch (err) {
      throw wrapFetchError(err);
    }

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new ProviderError(
        res.status || 503,
        text || "LOCAL_MODEL_NOT_AVAILABLE: Local NEXUS model engine is unavailable.",
      );
    }

    const data = (await res.json()) as {
      content?: string;
      model?: string;
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
    };
    return {
      content: data.content ?? "",
      model: data.model ?? model,
      provider: this.id,
      usage: {
        promptTokens: data.prompt_tokens ?? 0,
        completionTokens: data.completion_tokens ?? 0,
        totalTokens: data.total_tokens ?? 0,
      },
      latencyMs: Date.now() - start,
    };
  }

  async *streamChat(req: ChatRequest, model: string): AsyncGenerator<StreamChunk, void, unknown> {
    const resp = await this.chat(req, model);
    if (resp.content) {
      yield { type: "delta", content: resp.content };
    }
    yield { type: "done", usage: resp.usage };
  }
}
