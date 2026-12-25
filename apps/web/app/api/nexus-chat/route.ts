import { NextRequest, NextResponse } from "next/server";
import { chat, streamChat, anyProvidersConfigured } from "@/lib/ai/nexus";
import type { ChatRequest as NexusChatRequest } from "@/lib/ai/types";
import { ProviderError } from "@/lib/ai/errors";
import { requireAuth } from "@/lib/rbac";
import { resolveAttachmentContext } from "@/lib/chat-attachments";
import { recallMemories } from "@/lib/chat-memory";
import { gatherSourceCitations } from "@/lib/chat-retrieval";
import { buildChatContext } from "@/lib/chat-context";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const user = auth.user;

  let body: NexusChatRequest;
  try {
    body = (await req.json()) as NexusChatRequest;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.messages?.length) {
    return NextResponse.json(
      { error: "messages array is required and must not be empty" },
      { status: 400 },
    );
  }

  if (!body.model) {
    return NextResponse.json(
      { error: 'model is required (use "auto" or a catalog model id)' },
      { status: 400 },
    );
  }

  if (!anyProvidersConfigured()) {
    return NextResponse.json(
      {
        error: "No AI providers configured",
        detail:
          "Add API keys (OPENAI_API_KEY, ANTHROPIC_API_KEY, GOOGLE_AI_API_KEY, XAI_API_KEY, DEEPSEEK_API_KEY) or enable Ollama.",
      },
      { status: 503 },
    );
  }

  const latestUserMessage = [...body.messages].reverse().find((m) => m.role === "user");
  const queryText = latestUserMessage?.content ?? body.messages[body.messages.length - 1]?.content ?? "";

  const attachments = await resolveAttachmentContext(body.attachments, user.orgId);
  const memories =
    body.useMemory !== false
      ? await recallMemories({
          userId: user.sub,
          conversationId: body.conversationId,
          query: queryText,
          limit: 5,
        })
      : [];
  const citations = await gatherSourceCitations({
    query: queryText,
    organizationId: user.orgId,
    userId: user.sub,
    attachments,
    memories,
    enableKnowledgeSearch: body.useRetrieval !== false,
  });

  const { messages: contextMessages, tokenBudget } = buildChatContext({
    modelId: body.model,
    baseSystemPrompt: body.systemPrompt,
    historyMessages: body.messages.map((m) => ({
      role: (m.role === "assistant" || m.role === "system" ? m.role : "user") as
        | "user"
        | "assistant"
        | "system",
      content: m.content,
    })),
    attachments,
    memories,
    citations,
    maxOutputTokens: body.maxTokens,
  });

  const providerReq: NexusChatRequest = {
    ...body,
    messages: contextMessages,
    systemPrompt: undefined,
    usageContext: {
      organizationId: user.orgId,
      userId: user.sub,
      source: "nexus_chat",
    },
  };

  if (body.stream) {
    const encoder = new TextEncoder();
    const sseStream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (obj: unknown) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
          } catch {
            // client disconnected
          }
        };

        try {
          if (citations.length > 0) {
            send({ type: "citations", citations });
          }
          for await (const chunk of streamChat(providerReq)) {
            if (req.signal?.aborted) break;
            if (chunk.type === "done") {
              send({ ...chunk, tokenBudget });
            } else {
              send(chunk);
            }
            if (chunk.type === "error") break;
          }
        } catch (err) {
          if (!req.signal?.aborted) {
            if (err instanceof ProviderError) {
              send({ type: "error", error: err.message, status: err.status, reason: err.reason });
            } else {
              const msg = err instanceof Error ? err.message : String(err);
              send({ type: "error", error: msg });
            }
          }
        } finally {
          try {
            controller.close();
          } catch {
            // closed
          }
        }
      },
    });

    return new Response(sseStream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  }

  try {
    const response = await chat(providerReq);
    return NextResponse.json({ ...response, citations, tokenBudget });
  } catch (err) {
    if (err instanceof ProviderError) {
      return NextResponse.json(
        { error: err.message, status: err.status, reason: err.reason },
        { status: err.status },
      );
    }
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
