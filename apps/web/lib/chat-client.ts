/**
 * NEXUS AI — Client-side chat helper.
 *
 * Calls the /api/chat endpoint with AbortSignal cancellation support and
 * provides both streaming (SSE) and non-streaming interfaces.
 */

import type { ChatRequest, ChatResponse, StreamChunk } from "./ai/types";

export async function* streamChat(
  req: ChatRequest,
  options?: { signal?: AbortSignal },
): AsyncGenerator<StreamChunk, void, unknown> {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ ...req, stream: true }),
    signal: options?.signal,
  });

  if (!res.ok) {
    const err = (await res.json().catch(() => ({
      error: res.statusText,
    }))) as { error?: string; detail?: string };
    throw new Error(err.error ?? err.detail ?? `Chat failed (${res.status})`);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error("No response stream");

  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const events = buffer.split("\n\n");
      buffer = events.pop() ?? "";

      for (const event of events) {
        const data = event.trim();
        if (!data.startsWith("data: ")) continue;
        try {
          const chunk = JSON.parse(data.slice(6)) as StreamChunk;
          yield chunk;
        } catch {
          // skip malformed SSE chunk
        }
      }
    }
    if (buffer.trim().startsWith("data: ")) {
      try {
        yield JSON.parse(buffer.trim().slice(6)) as StreamChunk;
      } catch {
        // ignore trailing partial frame
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export async function chat(
  req: ChatRequest,
  options?: { signal?: AbortSignal },
): Promise<ChatResponse> {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ ...req, stream: false }),
    signal: options?.signal,
  });

  if (!res.ok) {
    const err = (await res.json().catch(() => ({
      error: res.statusText,
    }))) as { error?: string; detail?: string };
    throw new Error(err.error ?? err.detail ?? `Chat failed (${res.status})`);
  }

  return res.json();
}
