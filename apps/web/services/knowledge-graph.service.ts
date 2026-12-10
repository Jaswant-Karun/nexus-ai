export const kgSubnav = [
  { label: "Overview", href: "/knowledge-graph" },
  { label: "Graph Visualizer", href: "/knowledge-graph/visualization" },
  { label: "Entities & Nodes", href: "/knowledge-graph/nodes" },
  { label: "Relationships", href: "/knowledge-graph/relationships" },
  { label: "Search & Traverse", href: "/knowledge-graph/search" },
];

export interface KnowledgeEntityRecord {
  id: string;
  label: string;
  category: string;
  attributes?: Record<string, unknown>;
  source: string;
  sourceDocumentId?: string | null;
  confidence: number;
  projectId?: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: { outgoing: number; incoming: number };
}

export interface KnowledgeRelationshipRecord {
  id: string;
  subjectId: string;
  predicate: string;
  objectId: string;
  source: string;
  confidence: number;
  attributes?: Record<string, unknown>;
  projectId?: string | null;
  createdAt: string;
  subject: KnowledgeEntityRecord;
  object: KnowledgeEntityRecord;
}

export interface KnowledgeGraphStats {
  totalEntities: number;
  totalRelationships: number;
  categoriesCount: number;
  sourcesCount: number;
  categories: Array<{ category: string; count: number }>;
  predicates: Array<{ predicate: string; count: number }>;
}

export const knowledgeGraphService = {
  async getStats(projectId?: string) {
    const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
    const res = await fetch(`/api/knowledge-graph/stats${qs}`, { credentials: "include" });
    return res.json() as Promise<{ success: boolean; data?: KnowledgeGraphStats; error?: string }>;
  },

  async listEntities(params?: { q?: string; category?: string; projectId?: string; limit?: number }) {
    const qs = new URLSearchParams();
    if (params?.q) qs.set("q", params.q);
    if (params?.category) qs.set("category", params.category);
    if (params?.projectId) qs.set("projectId", params.projectId);
    if (params?.limit) qs.set("limit", String(params.limit));
    const res = await fetch(`/api/knowledge-graph/entities${qs.toString() ? `?${qs}` : ""}`, {
      credentials: "include",
    });
    return res.json() as Promise<{ success: boolean; data?: KnowledgeEntityRecord[]; error?: string }>;
  },

  async createEntity(payload: {
    label: string;
    category: string;
    attributes?: Record<string, unknown>;
    source?: string;
    confidence?: number;
    projectId?: string;
  }) {
    const res = await fetch("/api/knowledge-graph/entities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    return res.json() as Promise<{
      success: boolean;
      data?: KnowledgeEntityRecord;
      deduplicated?: boolean;
      error?: string;
    }>;
  },

  async updateEntity(id: string, payload: Partial<KnowledgeEntityRecord>) {
    const res = await fetch(`/api/knowledge-graph/entities/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    return res.json() as Promise<{ success: boolean; data?: KnowledgeEntityRecord; error?: string }>;
  },

  async deleteEntity(id: string) {
    const res = await fetch(`/api/knowledge-graph/entities/${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "include",
    });
    return res.json() as Promise<{ success: boolean; deleted?: boolean; error?: string }>;
  },

  async getNeighbors(id: string, depth = 1) {
    const res = await fetch(`/api/knowledge-graph/entities/${encodeURIComponent(id)}/neighbors?depth=${depth}`, {
      credentials: "include",
    });
    return res.json() as Promise<{
      success: boolean;
      data?: {
        root: KnowledgeEntityRecord;
        neighbors: Array<{
          hop: number;
          direction: "outgoing" | "incoming";
          relationshipId: string;
          predicate: string;
          confidence: number;
          source: string;
          entity: KnowledgeEntityRecord;
        }>;
      };
      error?: string;
    }>;
  },

  async listRelationships(params?: { q?: string; projectId?: string; limit?: number }) {
    const qs = new URLSearchParams();
    if (params?.q) qs.set("q", params.q);
    if (params?.projectId) qs.set("projectId", params.projectId);
    if (params?.limit) qs.set("limit", String(params.limit));
    const res = await fetch(`/api/knowledge-graph/relationships${qs.toString() ? `?${qs}` : ""}`, {
      credentials: "include",
    });
    return res.json() as Promise<{ success: boolean; data?: KnowledgeRelationshipRecord[]; error?: string }>;
  },

  async createRelationship(payload: {
    subjectId: string;
    predicate: string;
    objectId: string;
    source?: string;
    confidence?: number;
    projectId?: string;
  }) {
    const res = await fetch("/api/knowledge-graph/relationships", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    return res.json() as Promise<{
      success: boolean;
      data?: KnowledgeRelationshipRecord;
      deduplicated?: boolean;
      error?: string;
    }>;
  },

  async deleteRelationship(id: string) {
    const res = await fetch(`/api/knowledge-graph/relationships?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "include",
    });
    return res.json() as Promise<{ success: boolean; deleted?: boolean; error?: string }>;
  },
};
