/**
 * NEXUS AI — OpenAI Provider
 * Endpoint: POST https://api.openai.com/v1/chat/completions (OpenAI wire format)
 */

import type { ProviderId } from "../types";
import { OpenAICompatibleProvider } from "./openai-compatible";

export class OpenAIProvider extends OpenAICompatibleProvider {
  readonly id: ProviderId = "openai";
  readonly name = "OpenAI";

  protected get apiKey(): string {
    return (process.env.OPENAI_API_KEY ?? "").trim();
  }

  protected get baseUrl(): string {
    return (process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/$/, "");
  }
}
