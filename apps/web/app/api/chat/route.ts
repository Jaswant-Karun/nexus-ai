/**
 * POST /api/chat
 *
 * Production multi-model conversational workspace endpoint:
 * - Cookie & Bearer auth + strict user-level conversation ownership isolation
 * - Persistent user & assistant message history with auto-title generation
 * - Retry regeneration without duplicating user prompts
 * - File attachment excerpt extraction & citations
 * - Persistent conversation memory recall + rolling context summary
 * - Knowledge Base / storage retrieval citations
 * - Context window token budgeting
 * - SSE streaming with AbortSignal cancellation & clear normalized errors
 */

import { NextRequest, NextResponse } from "next/server";
import { chat, streamChat, anyProvidersConfigured } from "@/lib/ai/nexus";
import type { ChatRequest as NexusChatRequest } from "@/lib/ai/types";
import { ProviderError } from "@/lib/ai/errors";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { checkRateLimit } from "@/lib/rate-limit";
import { resolveAttachmentContext } from "@/lib/chat-attachments";
import { recallMemories, recordTurnMemories } from "@/lib/chat-memory";
import { gatherSourceCitations } from "@/lib/chat-retrieval";
import { buildChatContext } from "@/lib/chat-context";

export const runtime = "nodejs";
export const maxDuration = 120;

function deriveConversationTitle(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= 56) return clean;
  return `${clean.slice(0, 53)}...`;
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const user = auth.user;

  const rate = checkRateLimit(`chat:${user.sub}`, 60, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Chat rate limit exceeded. Retry in ${rate.retryAfterSeconds}s.` },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } },
    );
  }

  let body: NexusChatRequest;
  try {
    body = (await req.json()) as NexusChatRequest;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!Array.isArray(body.messages) || !body.messages.length) {
    return NextResponse.json(
      { error: "messages array is required and must not be empty" },
      { status: 400 },
    );
  }
  if (body.messages.length > 100) {
    return NextResponse.json(
      { error: "messages history cannot exceed 100 entries per turn" },
      { status: 400 },
    );
  }

  if (!body.model) {
    return NextResponse.json(
      { error: 'model is required (use "auto" or a catalog model id)' },
      { status: 400 },
    );
  }

  if (!body.conversationId) {
    return NextResponse.json({ error: "conversationId is required" }, { status: 400 });
  }

  const conversation = await prisma.conversation.findFirst({
    where: { id: body.conversationId, userId: user.sub },
    select: { id: true, title: true, summary: true, model: true },
  });
  if (!conversation) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  }

  const latestUserMessage = [...body.messages]
    .reverse()
    .find((message) => message.role === "user");
  if (!latestUserMessage?.content?.trim()) {
    return NextResponse.json({ error: "A user message is required" }, { status: 400 });
  }
  if (latestUserMessage.content.length > 50_000) {
    return NextResponse.json(
      { error: "Message exceeds maximum allowed length of 50,000 characters" },
      { status: 413 },
    );
  }

  if (!anyProvidersConfigured()) {
    return NextResponse.json(
      {
        error: "No AI providers configured",
        detail:
          "Add API keys (GOOGLE_AI_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY, XAI_API_KEY, DEEPSEEK_API_KEY) or enable Ollama.",
      },
      { status: 503 },
    );
  }

  const resolvedAttachments = await resolveAttachmentContext(
    body.attachments,
    user.orgId,
  );

  let savedUserMessageId: string | undefined;
  let updatedTitle = conversation.title;

  if (body.retryOfMessageId) {
    // Delete the previous assistant response so Retry replaces it cleanly
    await prisma.message.deleteMany({
      where: {
        id: body.retryOfMessageId,
        conversationId: conversation.id,
        role: "assistant",
      },
    });
    const lastUserDb = await prisma.message.findFirst({
      where: { conversationId: conversation.id, role: "user" },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    savedUserMessageId = lastUserDb?.id;
  } else {
    const attachmentPayload = resolvedAttachments.map((a) => ({
      id: a.id,
      name: a.name,
      mimeType: a.mimeType,
      sizeBytes: a.sizeBytes,
      category: a.category,
      storageUrl: a.storageUrl,
    }));

    const createdUserMsg = await prisma.message.create({
      data: {
        conversationId: conversation.id,
        role: "user",
        content: latestUserMessage.content.trim(),
        attachments: attachmentPayload.length > 0 ? attachmentPayload : undefined,
      },
      select: { id: true },
    });
    savedUserMessageId = createdUserMsg.id;

    if (
      conversation.title === "New Conversation" ||
      conversation.title === "API Chat"
    ) {
      updatedTitle = deriveConversationTitle(latestUserMessage.content);
    }

    await prisma.conversation.update({
      where: { id: conversation.id },
      data: {
        title: updatedTitle,
        model: body.model,
        lastMessageAt: new Date(),
      },
    });
  }

  // Load authoritative persisted conversation history + fallback to client payload if DB empty
  const dbMessages = await prisma.message.findMany({
    where: { conversationId: conversation.id },
    orderBy: { createdAt: "asc" },
    select: { role: true, content: true },
  });

  const historySource =
    dbMessages.length > 0
      ? dbMessages.map((m) => ({
          role: (m.role === "assistant" || m.role === "system" ? m.role : "user") as
            | "user"
            | "assistant"
            | "system",
          content: m.content,
        }))
      : body.messages.map((m) => ({
          role: (m.role === "assistant" || m.role === "system" ? m.role : "user") as
            | "user"
            | "assistant"
            | "system",
          content: m.content,
        }));

  const useMemory = body.useMemory !== false;
  const useRetrieval = body.useRetrieval !== false;

  const memories = useMemory
    ? await recallMemories({
        userId: user.sub,
        conversationId: conversation.id,
        query: latestUserMessage.content,
        limit: 6,
      })
    : [];

  const citations = await gatherSourceCitations({
    query: latestUserMessage.content,
    organizationId: user.orgId,
    userId: user.sub,
    attachments: resolvedAttachments,
    memories,
    enableKnowledgeSearch: useRetrieval,
  });

  const { messages: contextMessages, tokenBudget } = buildChatContext({
    modelId: body.model,
    baseSystemPrompt: body.systemPrompt,
    conversationSummary: conversation.summary,
    historyMessages: historySource,
    attachments: resolvedAttachments,
    memories,
    citations,
    maxOutputTokens: body.maxTokens,
  });

  const providerRequest: NexusChatRequest = {
    ...body,
    messages: contextMessages,
    systemPrompt: undefined, // already merged into contextMessages[0]
    usageContext: {
      organizationId: user.orgId,
      userId: user.sub,
      source: "chat",
      metadata: { conversationId: conversation.id },
    },
  };

  // ── Streaming response (SSE) ──
  if (body.stream) {
    const encoder = new TextEncoder();

    const sseStream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (obj: unknown) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
          } catch {
            // Stream closed by client abort
          }
        };

        const statusNotes: string[] = [];
        const emitStatus = (statusText: string) => {
          statusNotes.push(statusText);
          send({ type: "status", status: statusText });
        };

        if (resolvedAttachments.length > 0) {
          emitStatus(`Loaded ${resolvedAttachments.length} attachment(s) into context`);
        }
        if (memories.length > 0) {
          emitStatus(`Applied ${memories.length} conversation memory note(s)`);
        }
        if (citations.length > 0) {
          send({ type: "citations", citations });
        }
        emitStatus(
          body.model === "auto"
            ? "Routing via Nexus Auto multi-model selector"
            : `Generating with ${body.model}`,
        );

        let assistantContent = "";
        let resolvedModel = body.model;
        let resolvedProvider: NexusChatRequest["model"] | undefined;
        let totalTokens = 0;
        let fellBack = false;

        try {
          for await (const chunk of streamChat(providerRequest)) {
            if (req.signal?.aborted) {
              break;
            }

            if (chunk.type === "delta") {
              assistantContent += chunk.content;
              send(chunk);
            } else if (chunk.type === "done") {
              resolvedModel = chunk.model ?? resolvedModel;
              resolvedProvider = chunk.provider;
              totalTokens = chunk.usage?.totalTokens ?? 0;
              fellBack = Boolean(chunk.fellBack);
            } else if (chunk.type === "error") {
              send(chunk);
              return;
            } else {
              send(chunk);
            }
          }

          if (assistantContent.trim()) {
            const assistantMsg = await prisma.message.create({
              data: {
                conversationId: conversation.id,
                role: "assistant",
                content: assistantContent,
                model: resolvedModel,
                provider: resolvedProvider ?? null,
                tokensUsed: totalTokens || null,
                citations: citations.length > 0 ? JSON.parse(JSON.stringify(citations)) : undefined,
                statusNotes: statusNotes.length > 0 ? statusNotes : undefined,
              },
              select: { id: true },
            });

            await prisma.conversation.update({
              where: { id: conversation.id },
              data: { lastMessageAt: new Date(), model: resolvedModel },
            });

            if (useMemory && !req.signal?.aborted) {
              await recordTurnMemories({
                userId: user.sub,
                conversationId: conversation.id,
                userMessage: latestUserMessage.content,
                assistantMessage: assistantContent,
              });
            }

            send({
              type: "done",
              model: resolvedModel,
              provider: resolvedProvider,
              fellBack,
              usage: totalTokens ? { promptTokens: 0, completionTokens: 0, totalTokens } : undefined,
              userMessageId: savedUserMessageId,
              assistantMessageId: assistantMsg.id,
              conversationTitle: updatedTitle,
              tokenBudget,
            });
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
            // already closed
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

  // ── Non-streaming response (JSON) ──
  try {
    const response = await chat(providerRequest);
    const assistantMsg = await prisma.message.create({
      data: {
        conversationId: conversation.id,
        role: "assistant",
        content: response.content,
        model: response.model,
        provider: response.provider,
        tokensUsed: response.usage?.totalTokens ?? null,
        citations: citations.length > 0 ? JSON.parse(JSON.stringify(citations)) : undefined,
      },
      select: { id: true },
    });
    await prisma.conversation.update({
      where: { id: conversation.id },
      data: { lastMessageAt: new Date(), model: response.model },
    });
    if (useMemory) {
      await recordTurnMemories({
        userId: user.sub,
        conversationId: conversation.id,
        userMessage: latestUserMessage.content,
        assistantMessage: response.content,
      });
    }
    return NextResponse.json({
      ...response,
      userMessageId: savedUserMessageId,
      assistantMessageId: assistantMsg.id,
      conversationTitle: updatedTitle,
      citations,
      tokenBudget,
    });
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
