import type {
  DateRangeFilter,
  ResearchDepth,
  ResearchReportResponse,
  SearchExecutionResponse,
  SearchMode,
} from "@/lib/search-engine";

export const searchSubnav = [
  { label: "Search Home", href: "/search" },
  { label: "Results & Research", href: "/search/results" },
  { label: "Semantic Search", href: "/search/semantic" },
  { label: "Advanced Filters", href: "/search/advanced" },
  { label: "Saved Queries", href: "/search/saved" },
  { label: "Search History", href: "/search/history" },
];

export interface SearchHistoryRecord {
  id: string;
  query: string;
  mode: string;
  kind: string;
  providerUsed: string | null;
  status: string;
  resultCount: number;
  latencyMs: number;
  createdAt: string;
}

export interface SavedSearchRecord {
  id: string;
  title: string;
  query: string;
  mode: string;
  filters?: Record<string, unknown> | null;
  createdAt: string;
}

export const searchService = {
  async search(payload: {
    query: string;
    mode?: SearchMode;
    provider?: string;
    topK?: number;
    dateRange?: DateRangeFilter;
    allowedDomains?: string[];
  }) {
    const res = await fetch("/api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    return res.json() as Promise<{ success: boolean; data?: SearchExecutionResponse; error?: string }>;
  },

  async research(payload: {
    query: string;
    mode?: SearchMode;
    depth?: ResearchDepth;
    dateRange?: DateRangeFilter;
    allowedDomains?: string[];
    topK?: number;
  }) {
    const res = await fetch("/api/research", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    return res.json() as Promise<{ success: boolean; data?: ResearchReportResponse; error?: string }>;
  },

  async listHistory() {
    const res = await fetch("/api/search/history", { credentials: "include" });
    return res.json() as Promise<{ success: boolean; data?: SearchHistoryRecord[]; error?: string }>;
  },

  async clearHistory(id?: string) {
    const qs = id ? `?id=${encodeURIComponent(id)}` : "";
    const res = await fetch(`/api/search/history${qs}`, { method: "DELETE", credentials: "include" });
    return res.json() as Promise<{ success: boolean; error?: string }>;
  },

  async listSaved() {
    const res = await fetch("/api/search/saved", { credentials: "include" });
    return res.json() as Promise<{ success: boolean; data?: SavedSearchRecord[]; error?: string }>;
  },

  async saveQuery(payload: { title: string; query: string; mode?: string; filters?: Record<string, unknown> }) {
    const res = await fetch("/api/search/saved", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    return res.json() as Promise<{ success: boolean; data?: SavedSearchRecord; error?: string }>;
  },

  async removeSaved(id: string) {
    const res = await fetch(`/api/search/saved?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "include",
    });
    return res.json() as Promise<{ success: boolean; error?: string }>;
  },
};
