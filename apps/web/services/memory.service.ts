export const memorySubnav = [
  { label: "Overview", href: "/memory" },
  { label: "Long-Term Memory", href: "/memory/long-term" },
  { label: "Session & Working", href: "/memory/session" },
  { label: "Project & Agent Context", href: "/memory/context" },
  { label: "Settings", href: "/memory/settings" },
];

export interface MemoryRecord {
  id: string;
  content: string;
  scope: "session" | "conversation" | "project" | "long_term" | "working" | "agent";
  key?: string | null;
  importance: number;
  approved: boolean;
  enabled: boolean;
  projectId?: string | null;
  project?: { id: string; name: string } | null;
  conversationId?: string | null;
  expiresAt?: string | null;
  lastAccessedAt?: string | null;
  createdAt: string;
}

export interface MemoryPolicyRecord {
  memoryEnabled: boolean;
  autoApproveLongTerm: boolean;
  shortTermTtlHours: number;
  workingTtlHours: number;
  longTermRetentionDays: number;
  agentContextRetentionDays: number;
  projectRetentionDays: number;
  semanticSearchEnabled: boolean;
}

export const memoryService = {
  async list(params?: { scope?: string; projectId?: string; q?: string }) {
    const qs = new URLSearchParams();
    if (params?.scope) qs.set("scope", params.scope);
    if (params?.projectId) qs.set("projectId", params.projectId);
    if (params?.q) qs.set("q", params.q);
    const res = await fetch(`/api/memory${qs.toString() ? `?${qs}` : ""}`, { credentials: "include" });
    return res.json() as Promise<{ success: boolean; data?: MemoryRecord[]; policy?: MemoryPolicyRecord; error?: string }>;
  },

  async create(payload: {
    content: string;
    scope: string;
    key?: string;
    importance?: number;
    projectId?: string;
    ttlHours?: number;
    approved?: boolean;
  }) {
    const res = await fetch("/api/memory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    return res.json() as Promise<{ success: boolean; data?: MemoryRecord; error?: string }>;
  },

  async update(payload: {
    id: string;
    content?: string;
    importance?: number;
    approved?: boolean;
    enabled?: boolean;
  }) {
    const res = await fetch("/api/memory", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    return res.json() as Promise<{ success: boolean; data?: MemoryRecord; error?: string }>;
  },

  async search(payload: { query: string; scope?: string; projectId?: string; limit?: number }) {
    const res = await fetch("/api/memory/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    return res.json() as Promise<{ success: boolean; data?: MemoryRecord[]; error?: string }>;
  },

  async remove(id: string) {
    const res = await fetch(`/api/memory?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "include",
    });
    return res.json() as Promise<{ success: boolean; deleted?: boolean; error?: string }>;
  },

  async getPolicy() {
    const res = await fetch("/api/memory/policy", { credentials: "include" });
    return res.json() as Promise<{ success: boolean; data?: MemoryPolicyRecord; error?: string }>;
  },

  async updatePolicy(patch: Partial<MemoryPolicyRecord>) {
    const res = await fetch("/api/memory/policy", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(patch),
    });
    return res.json() as Promise<{ success: boolean; data?: MemoryPolicyRecord; error?: string }>;
  },

  async purge(scope?: string, projectId?: string) {
    const res = await fetch("/api/memory/policy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ scope, projectId }),
    });
    return res.json() as Promise<{ success: boolean; cleared?: number; error?: string }>;
  },
};
