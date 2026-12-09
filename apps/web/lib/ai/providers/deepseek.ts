/**
 * NEXUS AI — DeepSeek Provider
 * Endpoint: POST https://api.deepseek.com/v1/chat/completions (OpenAI-compatible)
 */

import type { ProviderId } from "../types";
import { OpenAICompatibleProvider } from "./openai-compatible";

export class DeepSeekProvider extends OpenAICompatibleProvider {
  readonly id: ProviderId = "deepseek";
  readonly name = "DeepSeek";

  protected get apiKey(): string {
    return (process.env.DEEPSEEK_API_KEY ?? "").trim();
  }

  protected get baseUrl(): string {
    return "https://api.deepseek.com/v1";
  }
}
