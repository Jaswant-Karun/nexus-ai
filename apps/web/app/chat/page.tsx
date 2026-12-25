"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Bot,
  Brain,
  Download,
  Menu,
  Paperclip,
  Send,
  Shield,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { AppNavbar } from "@/components/layout/AppNavbar";
import { AppSidebar } from "@/components/sidebar/AppSidebar";
import { useToast } from "@/components/common/Toast";
import { redactPromptPii } from "@/lib/ai/router";
import { ModelSelector } from "@/components/chat/ModelSelector";
import {
  ConversationSidebar,
  type ConversationListItem,
} from "@/components/chat/ConversationSidebar";
import { CitationList, type CitationItem } from "@/components/chat/CitationList";
import { MessageActions } from "@/components/chat/MessageActions";
import { MarkdownRenderer } from "@/components/markdown/MarkdownRenderer";
import { streamChat } from "@/lib/chat-client";
import { cn } from "@/lib/utils";

interface AttachmentChip {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  category?: string;
  excerpt?: string;
  tokenEstimate?: number;
  storageUrl?: string;
}

interface WorkspaceMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  time: string;
  model?: string | null;
  provider?: string | null;
  tokensUsed?: number | null;
  feedback?: number | null;
  attachments?: AttachmentChip[];
  citations?: CitationItem[];
  statusText?: string;
  streaming?: boolean;
  error?: boolean;
}

interface AgentInfo {
  type: string;
  name: string;
  description: string;
  icon: string;
}

interface TokenBudgetMeta {
  estimatedInputTokens: number;
  contextWindow: number;
  budgetLimit: number;
  historyIncludedCount: number;
  historyOmittedCount: number;
}

const STARTER_PROMPTS = [
  "Summarize the key trade-offs between PostgreSQL and Qdrant for hybrid RAG search.",
  "Write a TypeScript helper for retrying transient HTTP 503 responses with jitter.",
  "Create a comparison table of Gemini 2.5 Pro, Claude Sonnet, and GPT-4o.",
  "Design a fault-tolerant webhook ingestion pipeline with dead-letter recovery.",
];

const WELCOME_MESSAGE: WorkspaceMessage = {
  id: "welcome",
  role: "assistant",
  content: `## NEXUS AI Multi-Model Workspace

Ask a question, upload documents (\`.pdf\`, \`.docx\`, \`.md\`, \`.csv\`, code), or switch models anytime using **Nexus Auto** or manual model selection.

- **Persistent Threads:** Conversations, attachments, feedback, and memory are saved per user account.
- **Grounded Retrieval:** Enable **Memory** or **Knowledge** below to attach citations automatically.`,
  time: "",
};

function formatTime(iso?: string): string {
  if (typeof window === "undefined") return "--:--";
  const d = iso ? new Date(iso) : new Date();
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: true });
}

function makeTempId(): string {
  return `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function ChatWorkspacePage() {
  // ── Sidebar & Conversations ────────────────────────────────────────────────
  const [conversations, setConversations] = useState<ConversationListItem[]>([]);
  const [sidebarLoading, setSidebarLoading] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [archivedView, setArchivedView] = useState(false);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [activeTitle, setActiveTitle] = useState("New Conversation");

  // ── Active Thread State ────────────────────────────────────────────────────
  const [messages, setMessages] = useState<WorkspaceMessage[]>([WELCOME_MESSAGE]);
  const [threadLoading, setThreadLoading] = useState(false);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [liveStatus, setLiveStatus] = useState<string | null>(null);

  // ── Model, Agent, Memory, Retrieval, Attachments ──────────────────────────
  const [selectedModel, setSelectedModel] = useState("auto");
  const [useMemory, setUseMemory] = useState(true);
  const [useRetrieval, setUseRetrieval] = useState(true);
  const [privacyShield, setPrivacyShield] = useState(false);
  const { pushToast } = useToast();
  const [showAgents, setShowAgents] = useState(false);
  const [agentList, setAgentList] = useState<AgentInfo[]>([]);
  const [selectedAgent, setSelectedAgent] = useState("analytics");
  const [attachments, setAttachments] = useState<AttachmentChip[]>([]);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [tokenBudget, setTokenBudget] = useState<TokenBudgetMeta | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  // ── Auto-scroll on updates ─────────────────────────────────────────────────
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  // ── Load conversations list ────────────────────────────────────────────────
  const fetchConversations = useCallback(
    async (opts?: { search?: string; archived?: boolean }) => {
      setSidebarLoading(true);
      try {
        const q = (opts?.search ?? searchQuery).trim();
        const archived = opts?.archived ?? archivedView;
        const params = new URLSearchParams({
          archived: archived ? "true" : "false",
          limit: "50",
        });
        if (q) params.set("search", q);

        const res = await fetch(`/api/conversations?${params.toString()}`, {
          credentials: "include",
          cache: "no-store",
        });
        if (!res.ok) {
          setConversations([]);
          return;
        }
        const json = (await res.json()) as { data?: ConversationListItem[] };
        setConversations(json.data ?? []);
      } catch {
        setConversations([]);
      } finally {
        setSidebarLoading(false);
      }
    },
    [archivedView, searchQuery],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchConversations({ search: searchQuery, archived: archivedView });
    }, 150);
    return () => clearTimeout(timer);
  }, [searchQuery, archivedView, fetchConversations]);

  // ── Load specific conversation ─────────────────────────────────────────────
  const loadConversation = useCallback(async (id: string) => {
    setThreadLoading(true);
    setActiveConversationId(id);
    setTokenBudget(null);
    try {
      const res = await fetch(`/api/conversations/${id}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error(`Unable to load conversation (${res.status})`);
      }
      const json = (await res.json()) as {
        data?: {
          id: string;
          title: string;
          model?: string | null;
          messages: Array<{
            id: string;
            role: string;
            content: string;
            model?: string | null;
            provider?: string | null;
            tokensUsed?: number | null;
            feedback?: number | null;
            attachments?: AttachmentChip[] | null;
            citations?: CitationItem[] | null;
            createdAt: string;
          }>;
        };
      };
      const conv = json.data;
      if (!conv) return;
      setActiveTitle(conv.title);
      if (conv.model) setSelectedModel(conv.model);

      const loaded: WorkspaceMessage[] = conv.messages
        .filter((m) => m.role === "user" || m.role === "assistant")
        .map((m) => ({
          id: m.id,
          role: m.role as "user" | "assistant",
          content: m.content,
          time: formatTime(m.createdAt),
          model: m.model,
          provider: m.provider,
          tokensUsed: m.tokensUsed,
          feedback: m.feedback,
          attachments: Array.isArray(m.attachments) ? m.attachments : undefined,
          citations: Array.isArray(m.citations) ? m.citations : undefined,
        }));

      setMessages(loaded.length > 0 ? loaded : [WELCOME_MESSAGE]);
    } catch {
      setActiveConversationId(null);
      setMessages([WELCOME_MESSAGE]);
    } finally {
      setThreadLoading(false);
    }
  }, []);

  // ── Initial URL query handling & optional specialist agents catalog ────────
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const convParam = params.get("conversation");
    if (convParam) {
      void loadConversation(convParam);
    }

    fetch("/api/ai/api/v1/agents/list", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d: { agents?: AgentInfo[] }) => {
        if (d.agents) setAgentList(d.agents);
      })
      .catch(() => {});
  }, [loadConversation]);

  // ── Ensure conversation record exists in DB ────────────────────────────────
  const ensureConversation = async (): Promise<string> => {
    if (activeConversationId) return activeConversationId;

    const res = await fetch("/api/conversations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        title: "New Conversation",
        model: selectedModel,
      }),
    });
    const json = (await res.json()) as { data?: { id: string; title: string }; error?: string };
    if (!res.ok || !json.data?.id) {
      throw new Error(json.error ?? `Unable to create conversation (${res.status})`);
    }
    setActiveConversationId(json.data.id);
    setActiveTitle(json.data.title);
    return json.data.id;
  };

  // ── Sidebar Actions ────────────────────────────────────────────────────────
  const handleNewChat = () => {
    abortRef.current?.abort();
    setActiveConversationId(null);
    setActiveTitle("New Conversation");
    setMessages([WELCOME_MESSAGE]);
    setAttachments([]);
    setTokenBudget(null);
    setLiveStatus(null);
    window.history.replaceState(null, "", "/chat");
    textareaRef.current?.focus();
  };

  const handleRenameConversation = async (id: string, title: string) => {
    const res = await fetch(`/api/conversations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ title }),
    });
    if (res.ok) {
      if (id === activeConversationId) setActiveTitle(title);
      await fetchConversations();
    }
  };

  const handleTogglePin = async (id: string, pinned: boolean) => {
    const res = await fetch(`/api/conversations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ pinned }),
    });
    if (res.ok) await fetchConversations();
  };

  const handleToggleArchive = async (id: string, archived: boolean) => {
    const res = await fetch(`/api/conversations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ archived }),
    });
    if (res.ok) {
      if (id === activeConversationId && archived && !archivedView) {
        handleNewChat();
      }
      await fetchConversations();
    }
  };

  const handleDeleteConversation = async (id: string) => {
    const res = await fetch(`/api/conversations/${id}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (res.ok) {
      if (id === activeConversationId) handleNewChat();
      await fetchConversations();
    }
  };

  // ── Attachment Upload ──────────────────────────────────────────────────────
  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setAttachmentError(null);
    setUploadingAttachment(true);
    try {
      for (const file of Array.from(files)) {
        const form = new FormData();
        form.append("file", file);
        const res = await fetch("/api/chat/attachments", {
          method: "POST",
          credentials: "include",
          body: form,
        });
        const json = (await res.json()) as { data?: AttachmentChip; error?: string };
        if (!res.ok || !json.data) {
          throw new Error(json.error ?? `Upload failed for ${file.name}`);
        }
        setAttachments((prev) => [...prev, json.data!]);
      }
    } catch (err) {
      setAttachmentError(err instanceof Error ? err.message : "Attachment upload failed");
    } finally {
      setUploadingAttachment(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // ── Stop Generation ────────────────────────────────────────────────────────
  const handleStop = () => {
    abortRef.current?.abort();
    setStreaming(false);
    setLiveStatus("Generation stopped by user");
    setMessages((prev) =>
      prev.map((m) => (m.streaming ? { ...m, streaming: false } : m)),
    );
  };

  // ── Send Multi-Model Prompt ────────────────────────────────────────────────
  const runChatTurn = async (params: {
    userText: string;
    turnAttachments: AttachmentChip[];
    retryAssistantId?: string;
  }) => {
    const convId = await ensureConversation();
    const controller = new AbortController();
    abortRef.current = controller;

    const assistantTempId = makeTempId();
    const userTempId = makeTempId();

    setStreaming(true);
    setLiveStatus(
      selectedModel === "auto"
        ? "Selecting model via Nexus Auto"
        : `Sending request to ${selectedModel}`,
    );

    if (params.retryAssistantId) {
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== params.retryAssistantId && m.id !== "welcome"),
        {
          id: assistantTempId,
          role: "assistant",
          content: "",
          time: formatTime(),
          streaming: true,
        },
      ]);
    } else {
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== "welcome"),
        {
          id: userTempId,
          role: "user",
          content: params.userText,
          time: formatTime(),
          attachments: params.turnAttachments.length > 0 ? params.turnAttachments : undefined,
        },
        {
          id: assistantTempId,
          role: "assistant",
          content: "",
          time: formatTime(),
          streaming: true,
        },
      ]);
    }

    const cleanHistory = messages
      .filter((m) => m.id !== "welcome" && m.id !== params.retryAssistantId && !m.error && m.content.trim())
      .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));

    const requestMessages = params.retryAssistantId
      ? cleanHistory
      : [...cleanHistory, { role: "user" as const, content: params.userText }];

    let turnCitations: CitationItem[] = [];

    try {
      for await (const chunk of streamChat(
        {
          model: selectedModel,
          conversationId: convId,
          messages: requestMessages,
          temperature: 0.6,
          attachments: params.turnAttachments,
          useMemory,
          useRetrieval,
          retryOfMessageId: params.retryAssistantId,
        },
        { signal: controller.signal },
      )) {
        if (chunk.type === "status") {
          setLiveStatus(chunk.status);
        } else if (chunk.type === "citations") {
          turnCitations = chunk.citations;
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantTempId ? { ...m, citations: turnCitations } : m)),
          );
        } else if (chunk.type === "delta") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantTempId ? { ...m, content: m.content + chunk.content } : m,
            ),
          );
        } else if (chunk.type === "done") {
          if (chunk.tokenBudget) setTokenBudget(chunk.tokenBudget);
          if (chunk.conversationTitle) setActiveTitle(chunk.conversationTitle);

          setMessages((prev) =>
            prev.map((m) => {
              if (m.id === userTempId && chunk.userMessageId) {
                return { ...m, id: chunk.userMessageId };
              }
              if (m.id === assistantTempId) {
                return {
                  ...m,
                  id: chunk.assistantMessageId ?? m.id,
                  streaming: false,
                  model: chunk.model,
                  provider: chunk.provider,
                  tokensUsed: chunk.usage?.totalTokens,
                  citations: turnCitations.length > 0 ? turnCitations : m.citations,
                };
              }
              return m;
            }),
          );
          setLiveStatus(null);
        } else if (chunk.type === "error") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantTempId
                ? {
                    ...m,
                    streaming: false,
                    error: true,
                    content: chunk.error || "Model request failed.",
                  }
                : m,
            ),
          );
          setLiveStatus(null);
        }
      }

      await fetchConversations();
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantTempId ? { ...m, streaming: false } : m,
          ),
        );
      } else {
        const msg = err instanceof Error ? err.message : "Failed to complete response";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantTempId
              ? { ...m, streaming: false, error: true, content: msg }
              : m,
          ),
        );
        setLiveStatus(null);
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  // ── Specialist Agent Sub-Mode ──────────────────────────────────────────────
  const runSpecialistAgentTurn = async (text: string) => {
    const convId = await ensureConversation();
    const userTempId = makeTempId();
    const assistantTempId = makeTempId();

    setStreaming(true);
    setLiveStatus(`Executing ${selectedAgent} specialist agent`);
    setMessages((prev) => [
      ...prev.filter((m) => m.id !== "welcome"),
      { id: userTempId, role: "user", content: text, time: formatTime() },
      { id: assistantTempId, role: "assistant", content: "", time: formatTime(), streaming: true },
    ]);

    try {
      await fetch(`/api/conversations/${convId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ role: "user", content: text }),
      });

      const res = await fetch("/api/ai/api/v1/agents/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          agent_type: selectedAgent,
          task: text,
          context: attachments.map((a) => `${a.name}:\n${a.excerpt ?? ""}`).join("\n\n"),
          documents: [],
          data: {},
          model: selectedModel === "auto" ? "auto" : selectedModel,
          temperature: 0.4,
        }),
      });

      const data = (await res.json()) as {
        answer?: string;
        tokens_used?: number;
        model_used?: string;
        error?: string;
        detail?: string;
      };

      const content = data.answer || data.error || data.detail || "Agent did not return a response.";
      const isErr = !res.ok || !data.answer;

      let savedAssistantId = assistantTempId;
      if (!isErr) {
        const saveRes = await fetch(`/api/conversations/${convId}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            role: "assistant",
            content,
            model: data.model_used ?? selectedAgent,
            tokensUsed: data.tokens_used ?? undefined,
          }),
        });
        const saveJson = (await saveRes.json().catch(() => null)) as { data?: { id: string } } | null;
        if (saveJson?.data?.id) savedAssistantId = saveJson.data.id;
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantTempId
            ? {
                ...m,
                id: savedAssistantId,
                streaming: false,
                content,
                model: data.model_used ?? `${selectedAgent} agent`,
                tokensUsed: data.tokens_used,
                error: isErr,
              }
            : m,
        ),
      );
      await fetchConversations();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Agent execution failed";
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantTempId
            ? { ...m, streaming: false, error: true, content: msg }
            : m,
        ),
      );
    } finally {
      setStreaming(false);
      setLiveStatus(null);
    }
  };

  // ── Submit Prompt ──────────────────────────────────────────────────────────
  const handleSubmit = async () => {
    const trimmed = input.trim();
    if (!trimmed || streaming || uploadingAttachment) return;

    const currentAttachments = [...attachments];
    setInput("");
    setAttachments([]);
    textareaRef.current?.focus();

    if (showAgents) {
      await runSpecialistAgentTurn(trimmed);
    } else {
      await runChatTurn({ userText: trimmed, turnAttachments: currentAttachments });
    }
  };

  // ── Retry Assistant Message ────────────────────────────────────────────────
  const handleRetry = async (assistantMessageId: string) => {
    if (streaming) return;
    const idx = messages.findIndex((m) => m.id === assistantMessageId);
    if (idx === -1) return;

    const precedingUser = [...messages.slice(0, idx)]
      .reverse()
      .find((m) => m.role === "user");
    if (!precedingUser) return;

    await runChatTurn({
      userText: precedingUser.content,
      turnAttachments: precedingUser.attachments ?? [],
      retryAssistantId: assistantMessageId.startsWith("tmp-") ? undefined : assistantMessageId,
    });
  };

  // ── Message Feedback ───────────────────────────────────────────────────────
  const handleFeedback = async (messageId: string, rating: 1 | -1) => {
    if (!activeConversationId || messageId.startsWith("tmp-") || messageId === "welcome") return;
    const target = messages.find((m) => m.id === messageId);
    const nextRating = target?.feedback === rating ? 0 : rating;

    const res = await fetch(
      `/api/conversations/${activeConversationId}/messages/${messageId}/feedback`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ rating: nextRating }),
      },
    );
    if (res.ok) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId ? { ...m, feedback: nextRating === 0 ? null : nextRating } : m,
        ),
      );
    }
  };

  // ── Export Conversation ────────────────────────────────────────────────────
  const handleExport = (format: "md" | "json") => {
    setExportOpen(false);
    if (activeConversationId) {
      window.open(`/api/conversations/${activeConversationId}/export?format=${format}`, "_blank");
      return;
    }

    const content =
      format === "json"
        ? JSON.stringify({ title: activeTitle, messages }, null, 2)
        : `# ${activeTitle}\n\n${messages.map((m) => `### ${m.role}\n\n${m.content}`).join("\n\n---\n\n")}`;
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `nexus-chat.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const currentAgent = agentList.find((a) => a.type === selectedAgent);

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-gray-950 text-gray-100">
      <AppNavbar brandName="NEXUS AI" />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <AppSidebar activeNav="chat" />

        <ConversationSidebar
          conversations={conversations}
          activeId={activeConversationId}
          searchQuery={searchQuery}
          archivedView={archivedView}
          loading={sidebarLoading}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          onSearchChange={setSearchQuery}
          onToggleArchivedView={setArchivedView}
          onSelect={(id) => void loadConversation(id)}
          onCreateNew={handleNewChat}
          onRename={handleRenameConversation}
          onTogglePin={handleTogglePin}
          onToggleArchive={handleToggleArchive}
          onDelete={handleDeleteConversation}
        />

        {/* ── Main Workspace ─────────────────────────────────────────────── */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Top Bar */}
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-dark-900/70 px-3 py-2.5 backdrop-blur-sm sm:px-4">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                aria-label="Open conversations menu"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10 lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>

              <div className="min-w-0">
                <h1 className="truncate text-sm font-bold text-white">{activeTitle}</h1>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                  {tokenBudget ? (
                    <span>
                      Context: ~{tokenBudget.estimatedInputTokens.toLocaleString()} /{" "}
                      {tokenBudget.budgetLimit.toLocaleString()} tokens
                      {tokenBudget.historyOmittedCount > 0
                        ? ` (${tokenBudget.historyOmittedCount} older compacted)`
                        : ""}
                    </span>
                  ) : (
                    <span>Multi-Model Persistent Workspace</span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setShowAgents((v) => !v)}
                className={cn(
                  "inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition",
                  showAgents
                    ? "border-indigo-500/40 bg-indigo-500/15 text-indigo-300"
                    : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white",
                )}
              >
                <Bot className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Agents</span>
              </button>

              {!showAgents && (
                <ModelSelector
                  value={selectedModel}
                  onChange={setSelectedModel}
                  disabled={streaming}
                />
              )}

              {/* Export Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setExportOpen((o) => !o)}
                  title="Export conversation"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Export</span>
                </button>
                {exportOpen && (
                  <div className="absolute right-0 top-full z-40 mt-1.5 w-44 rounded-xl border border-white/10 bg-dark-900 p-1 shadow-xl">
                    <button
                      type="button"
                      onClick={() => handleExport("md")}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-slate-200 hover:bg-white/10"
                    >
                      Markdown (.md)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExport("json")}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-slate-200 hover:bg-white/10"
                    >
                      JSON Transcript (.json)
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Specialist Agents Strip */}
          {showAgents && agentList.length > 0 && (
            <div className="flex gap-1.5 overflow-x-auto border-b border-white/[0.05] bg-dark-900/40 px-4 py-2 shrink-0">
              {agentList.map((a) => (
                <button
                  key={a.type}
                  type="button"
                  onClick={() => setSelectedAgent(a.type)}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition",
                    selectedAgent === a.type
                      ? "bg-indigo-600 text-white"
                      : "border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10",
                  )}
                >
                  <span>{a.icon}</span>
                  <span>{a.name.replace(" Agent", "")}</span>
                </button>
              ))}
            </div>
          )}

          {/* Message Feed */}
          <div className="flex-1 space-y-5 overflow-y-auto px-3 py-4 sm:px-6">
            {threadLoading ? (
              <div className="space-y-4">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-20 animate-pulse rounded-2xl bg-white/[0.04]" />
                ))}
              </div>
            ) : (
              <>
                {messages.length <= 1 && messages[0]?.id === "welcome" && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {STARTER_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => {
                          setInput(prompt);
                          textareaRef.current?.focus();
                        }}
                        className="flex items-start gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-left text-xs text-slate-300 transition hover:border-indigo-500/40 hover:bg-indigo-500/10 hover:text-white"
                      >
                        <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-400" />
                        <span className="break-words">{prompt}</span>
                      </button>
                    ))}
                  </div>
                )}

                {messages.map((msg, idx) => {
                  const isUser = msg.role === "user";
                  const isLast = idx === messages.length - 1;
                  return (
                    <div
                      key={msg.id}
                      className={cn("flex gap-2.5 sm:gap-3", isUser ? "flex-row-reverse" : "flex-row")}
                    >
                      <div
                        className={cn(
                          "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
                          isUser
                            ? "bg-indigo-600 text-white"
                            : msg.error
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-gradient-to-br from-indigo-500 to-cyan-500 text-white",
                        )}
                      >
                        {isUser ? "U" : "AI"}
                      </div>

                      <div
                        className={cn(
                          "min-w-0 max-w-[92%] space-y-1 sm:max-w-[80%]",
                          isUser && "flex flex-col items-end",
                        )}
                      >
                        {isUser && msg.attachments && msg.attachments.length > 0 && (
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {msg.attachments.map((att) => (
                              <span
                                key={att.id}
                                className="inline-flex max-w-full items-center gap-1 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[11px] text-cyan-200"
                              >
                                <Paperclip className="h-3 w-3 shrink-0" />
                                <span className="truncate">{att.name}</span>
                              </span>
                            ))}
                          </div>
                        )}

                        <div
                          className={cn(
                            "min-w-0 max-w-full rounded-2xl px-3.5 py-3 text-sm leading-relaxed sm:px-4",
                            isUser
                              ? "rounded-tr-sm border border-indigo-500/30 bg-indigo-600/20 text-white"
                              : msg.error
                                ? "rounded-tl-sm border border-rose-500/30 bg-rose-500/10 text-rose-200"
                                : "rounded-tl-sm border border-white/[0.06] bg-dark-800/70 text-slate-100",
                          )}
                        >
                          {isUser ? (
                            <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                          ) : msg.content ? (
                            <>
                              <MarkdownRenderer content={msg.content} />
                              {msg.streaming && (
                                <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-indigo-400 align-middle" />
                              )}
                            </>
                          ) : msg.streaming ? (
                            <span className="text-xs text-slate-400">
                              {liveStatus ?? "Connecting to provider…"}
                            </span>
                          ) : null}
                        </div>

                        {!isUser && msg.citations && msg.citations.length > 0 && (
                          <CitationList citations={msg.citations} />
                        )}

                        {!isUser && !msg.streaming && msg.id !== "welcome" && (
                          <div className="space-y-1">
                            <MessageActions
                              content={msg.content}
                              feedback={msg.feedback}
                              canRetry={isLast || Boolean(msg.error)}
                              disabled={streaming}
                              onFeedback={
                                activeConversationId && !msg.id.startsWith("tmp-")
                                  ? (r) => void handleFeedback(msg.id, r)
                                  : undefined
                              }
                              onRetry={() => void handleRetry(msg.id)}
                            />
                            <p className="flex flex-wrap items-center gap-1.5 px-1 text-[10px] text-slate-500">
                              {msg.time && <span>{msg.time}</span>}
                              {msg.model && (
                                <>
                                  <span>·</span>
                                  <span className="text-cyan-400/80">{msg.model}</span>
                                </>
                              )}
                              {msg.provider && (
                                <>
                                  <span>·</span>
                                  <span className="capitalize">{msg.provider}</span>
                                </>
                              )}
                              {msg.tokensUsed ? (
                                <>
                                  <span>·</span>
                                  <span>{msg.tokensUsed.toLocaleString()} tokens</span>
                                </>
                              ) : null}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Composer */}
          <footer className="shrink-0 border-t border-white/[0.06] bg-dark-900/70 px-3 pb-3 pt-2.5 backdrop-blur-sm sm:px-4">
            {/* Context Controls & Status Row */}
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setUseMemory((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-medium transition",
                    useMemory
                      ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                      : "border-white/10 bg-white/5 text-slate-400",
                  )}
                >
                  <Brain className="h-3 w-3" />
                  Memory {useMemory ? "On" : "Off"}
                </button>
                <button
                  type="button"
                  onClick={() => setUseRetrieval((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-medium transition",
                    useRetrieval
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                      : "border-white/10 bg-white/5 text-slate-400",
                  )}
                >
                  <BookOpen className="h-3 w-3" />
                  Citations {useRetrieval ? "On" : "Off"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !privacyShield;
                    setPrivacyShield(next);
                    if (next) {
                      const check = redactPromptPii(input);
                      if (check.redactionCount > 0) {
                        setInput(check.redactedText);
                        pushToast({
                          title: "Privacy Shield active",
                          description: `Scrubbed ${check.redactionCount} sensitive item(s) before sending.`,
                          variant: "info",
                        });
                      }
                    }
                  }}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-medium transition",
                    privacyShield
                      ? "border-fuchsia-500/30 bg-fuchsia-500/15 text-fuchsia-300"
                      : "border-white/10 bg-white/5 text-slate-400",
                  )}
                >
                  <Shield className="h-3 w-3" />
                  Privacy {privacyShield ? "On" : "Off"}
                </button>
              </div>

              {liveStatus && (
                <span className="truncate text-cyan-300/90">{liveStatus}</span>
              )}
            </div>

            {attachmentError && (
              <div className="mb-2 flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200">
                <span>{attachmentError}</span>
                <button type="button" onClick={() => setAttachmentError(null)}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {attachments.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {attachments.map((att) => (
                  <span
                    key={att.id}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-xs text-cyan-200"
                  >
                    <Paperclip className="h-3 w-3 shrink-0" />
                    <span className="max-w-[160px] truncate">{att.name}</span>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                      aria-label={`Remove ${att.name}`}
                      className="text-cyan-300 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex items-end gap-2">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".txt,.md,.csv,.json,.pdf,.docx,.py,.ts,.tsx,.js,.jsx,.sql,.yaml,.yml,.log"
                className="hidden"
                onChange={(e) => void handleUploadFiles(e.target.files)}
              />
              <button
                type="button"
                disabled={streaming || uploadingAttachment}
                onClick={() => fileInputRef.current?.click()}
                title="Attach document, code, or text file"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
              >
                {uploadingAttachment ? (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                ) : (
                  <Paperclip className="h-4 w-4" />
                )}
              </button>

              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSubmit();
                  }
                }}
                placeholder={
                  showAgents && currentAgent
                    ? `Task for ${currentAgent.name}…`
                    : "Message NEXUS AI… (Enter to send, Shift+Enter for new line)"
                }
                rows={1}
                disabled={streaming}
                className="min-h-[44px] max-h-32 flex-1 resize-none rounded-2xl border border-white/10 bg-dark-800/80 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500/50 focus:outline-none disabled:opacity-60 sm:px-4"
              />

              {streaming ? (
                <button
                  type="button"
                  onClick={handleStop}
                  title="Stop generation"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-600 text-white shadow-lg transition hover:bg-rose-500"
                >
                  <Square className="h-4 w-4 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSubmit()}
                  disabled={!input.trim() || uploadingAttachment}
                  title="Send message"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-lg transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              )}
            </div>
          </footer>
        </main>
      </div>
    </div>
  );
}
