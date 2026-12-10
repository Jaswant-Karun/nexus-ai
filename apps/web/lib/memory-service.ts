import crypto from "node:crypto";
import type { Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";

export const VALID_MEMORY_SCOPES = [
  "conversation",
  "project",
  "long_term",
  "working",
  "agent",
  "session",
] as const;

export type MemoryScopeType = (typeof VALID_MEMORY_SCOPES)[number];

export class MemoryAccessError extends Error {
  status: number;
  constructor(message: string, status = 403) {
    super(message);
    this.status = status;
  }
}

function vectorCollectionForOrg(organizationId: string): string {
  const safe = organizationId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
  return `nexus_memories_${safe || "default"}`;
}

function deterministicUuidForMemory(memoryId: string): string {
  const hex = crypto.createHash("sha256").update(`mem:${memoryId}`).digest("hex").slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function aiServiceUrl(): string {
  return (process.env.AI_SERVICE_URL ?? "http://127.0.0.1:8001").replace(/\/$/, "");
}

async function syncMemoryVector(params: {
  organizationId: string;
  memoryId: string;
  userId: string;
  scope: string;
  projectId: string | null;
  content: string;
  importance: number;
}): Promise<string | null> {
  const vectorId = deterministicUuidForMemory(params.memoryId);
  try {
    const res = await fetch(`${aiServiceUrl()}/api/v1/vector-search/index`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        collection: vectorCollectionForOrg(params.organizationId),
        documents: [params.content],
        ids: [vectorId],
        embed_model: "auto",
        metadata: [
          {
            memoryId: params.memoryId,
            userId: params.userId,
            organizationId: params.organizationId,
            projectId: params.projectId ?? "",
            scope: params.scope,
            importance: params.importance,
          },
        ],
      }),
      signal: AbortSignal.timeout(4_000),
    });
    return res.ok ? vectorId : null;
  } catch {
    return null;
  }
}

async function deleteMemoryVectors(organizationId: string, memoryIds: string[], vectorIds: Array<string | null>): Promise<void> {
  const ids = vectorIds.filter((v): v is string => Boolean(v));
  const fallbackIds = memoryIds.map((id) => deterministicUuidForMemory(id));
  const combined = Array.from(new Set([...ids, ...fallbackIds]));
  if (combined.length === 0) return;

  try {
    await fetch(`${aiServiceUrl()}/api/v1/vector-search/delete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        collection: vectorCollectionForOrg(organizationId),
        ids: combined,
      }),
      signal: AbortSignal.timeout(4_000),
    });
  } catch {
    // Non-fatal when vector engine is offline
  }
}

export async function getOrCreateMemoryPolicy(userId: string, organizationId: string) {
  return prisma.memoryPolicy.upsert({
    where: { userId },
    create: {
      userId,
      organizationId,
    },
    update: {},
  });
}

export async function updateMemoryPolicy(
  userId: string,
  organizationId: string,
  patch: Partial<{
    memoryEnabled: boolean;
    autoApproveLongTerm: boolean;
    shortTermTtlHours: number;
    workingTtlHours: number;
    longTermRetentionDays: number;
    agentContextRetentionDays: number;
    projectRetentionDays: number;
    semanticSearchEnabled: boolean;
  }>,
) {
  const clamp = (val: unknown, min: number, max: number): number | undefined => {
    if (typeof val !== "number" || !Number.isFinite(val)) return undefined;
    return Math.max(min, Math.min(max, Math.round(val)));
  };

  const cleanPatch = {
    ...(typeof patch.memoryEnabled === "boolean" ? { memoryEnabled: patch.memoryEnabled } : {}),
    ...(typeof patch.autoApproveLongTerm === "boolean" ? { autoApproveLongTerm: patch.autoApproveLongTerm } : {}),
    ...(typeof patch.semanticSearchEnabled === "boolean" ? { semanticSearchEnabled: patch.semanticSearchEnabled } : {}),
    ...(clamp(patch.shortTermTtlHours, 1, 720) !== undefined ? { shortTermTtlHours: clamp(patch.shortTermTtlHours, 1, 720)! } : {}),
    ...(clamp(patch.workingTtlHours, 1, 168) !== undefined ? { workingTtlHours: clamp(patch.workingTtlHours, 1, 168)! } : {}),
    ...(clamp(patch.longTermRetentionDays, 1, 3650) !== undefined
      ? { longTermRetentionDays: clamp(patch.longTermRetentionDays, 1, 3650)! }
      : {}),
    ...(clamp(patch.agentContextRetentionDays, 1, 730) !== undefined
      ? { agentContextRetentionDays: clamp(patch.agentContextRetentionDays, 1, 730)! }
      : {}),
    ...(clamp(patch.projectRetentionDays, 1, 3650) !== undefined
      ? { projectRetentionDays: clamp(patch.projectRetentionDays, 1, 3650)! }
      : {}),
  };

  return prisma.memoryPolicy.upsert({
    where: { userId },
    create: {
      userId,
      organizationId,
      ...cleanPatch,
    },
    update: cleanPatch,
  });
}

export async function assertProjectAccess(
  userId: string,
  organizationId: string,
  projectId: string,
  mode: "read" | "write",
): Promise<{ role: string }> {
  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId },
    include: { members: { where: { userId } } },
  });

  if (!project) {
    throw new MemoryAccessError("Project not found in your organization.", 404);
  }

  const membership = project.members[0];
  const isOwner = project.ownerId === userId || membership?.role === "OWNER";
  const isEditor = isOwner || membership?.role === "EDITOR";
  const isViewer = isEditor || membership?.role === "VIEWER";

  if (mode === "read" && !isViewer) {
    throw new MemoryAccessError("Forbidden: you do not have access to this project's memory.", 403);
  }
  if (mode === "write" && !isEditor) {
    throw new MemoryAccessError("Forbidden: project write permission required.", 403);
  }
  return { role: isOwner ? "OWNER" : membership?.role ?? "VIEWER" };
}

export async function pruneExpiredMemories(params: {
  organizationId: string;
  userId?: string;
}): Promise<number> {
  const now = new Date();
  const expired = await prisma.conversationMemory.findMany({
    where: {
      expiresAt: { lte: now },
      ...(params.userId ? { userId: params.userId } : {}),
      ...(params.organizationId ? { organizationId: params.organizationId } : {}),
    },
    select: { id: true, vectorId: true, organizationId: true },
    take: 250,
  });

  if (expired.length === 0) return 0;

  await deleteMemoryVectors(
    params.organizationId,
    expired.map((m) => m.id),
    expired.map((m) => m.vectorId),
  );

  const deleted = await prisma.conversationMemory.deleteMany({
    where: { id: { in: expired.map((m) => m.id) } },
  });
  return deleted.count;
}

export function computeExpiresAt(
  scope: string,
  policy: {
    shortTermTtlHours: number;
    workingTtlHours: number;
    longTermRetentionDays: number;
    agentContextRetentionDays: number;
    projectRetentionDays: number;
  },
  ttlHoursOverride?: number | null,
): Date | null {
  const now = Date.now();
  if (typeof ttlHoursOverride === "number" && ttlHoursOverride > 0) {
    return new Date(now + ttlHoursOverride * 3600_000);
  }
  switch (scope) {
    case "working":
      return new Date(now + policy.workingTtlHours * 3600_000);
    case "session":
    case "conversation":
      return new Date(now + policy.shortTermTtlHours * 3600_000);
    case "agent":
      return new Date(now + policy.agentContextRetentionDays * 86400_000);
    case "project":
      return new Date(now + policy.projectRetentionDays * 86400_000);
    case "long_term":
      return new Date(now + policy.longTermRetentionDays * 86400_000);
    default:
      return new Date(now + policy.shortTermTtlHours * 3600_000);
  }
}

export async function createMemoryEntry(params: {
  userId: string;
  organizationId: string;
  content: string;
  scope?: string;
  key?: string | null;
  importance?: number;
  conversationId?: string | null;
  projectId?: string | null;
  approved?: boolean;
  enabled?: boolean;
  ttlHours?: number | null;
  metadata?: Record<string, unknown>;
  isSuggested?: boolean;
}) {
  const policy = await getOrCreateMemoryPolicy(params.userId, params.organizationId);
  if (!policy.memoryEnabled) {
    throw new MemoryAccessError("Memory recording is disabled in your privacy settings.", 403);
  }

  const scope = VALID_MEMORY_SCOPES.includes(params.scope as MemoryScopeType)
    ? (params.scope as MemoryScopeType)
    : "conversation";

  if (params.projectId) {
    await assertProjectAccess(params.userId, params.organizationId, params.projectId, "write");
  }

  await pruneExpiredMemories({ organizationId: params.organizationId, userId: params.userId });

  const cleanContent = params.content.trim();
  const existing = await prisma.conversationMemory.findFirst({
    where: {
      userId: params.userId,
      organizationId: params.organizationId,
      scope,
      projectId: params.projectId ?? null,
      conversationId: params.conversationId ?? null,
      content: cleanContent,
    },
  });
  if (existing) {
    return existing;
  }

  const approved =
    typeof params.approved === "boolean"
      ? params.approved
      : scope === "long_term" && params.isSuggested
        ? policy.autoApproveLongTerm
        : true;
  const enabled = typeof params.enabled === "boolean" ? params.enabled : true;
  const importance = Math.max(1, Math.min(10, Math.round(params.importance ?? 5)));
  const expiresAt = computeExpiresAt(scope, policy, params.ttlHours);

  const created = await prisma.conversationMemory.create({
    data: {
      userId: params.userId,
      organizationId: params.organizationId,
      conversationId: params.conversationId ?? null,
      projectId: params.projectId ?? null,
      scope,
      key: params.key?.trim() || null,
      content: cleanContent,
      importance,
      approved,
      enabled,
      metadata: (params.metadata ?? {}) as Prisma.InputJsonValue,
      expiresAt,
    },
  });

  if (approved && enabled && policy.semanticSearchEnabled) {
    const vectorId = await syncMemoryVector({
      organizationId: params.organizationId,
      memoryId: created.id,
      userId: params.userId,
      scope,
      projectId: params.projectId ?? null,
      content: cleanContent,
      importance,
    });
    if (vectorId) {
      return prisma.conversationMemory.update({
        where: { id: created.id },
        data: { vectorId },
      });
    }
  }

  return created;
}

export async function listMemoriesForUser(params: {
  userId: string;
  organizationId: string;
  scope?: string | null;
  projectId?: string | null;
  conversationId?: string | null;
  includeUnapproved?: boolean;
  query?: string | null;
  limit?: number;
}) {
  await pruneExpiredMemories({ organizationId: params.organizationId, userId: params.userId });

  if (params.projectId) {
    await assertProjectAccess(params.userId, params.organizationId, params.projectId, "read");
  }

  // Build strict isolation filter:
  // Either user owns the memory inside their org, OR it's a shared project memory for the specifically requested authorized project.
  const where: Prisma.ConversationMemoryWhereInput = {
    AND: [
      {
        OR: [{ organizationId: params.organizationId }, { organizationId: null }],
      },
      params.projectId
        ? { projectId: params.projectId }
        : { userId: params.userId },
    ],
  };

  if (params.scope) {
    where.scope = params.scope;
  }
  if (params.conversationId) {
    where.conversationId = params.conversationId;
  }
  if (params.includeUnapproved === false) {
    where.approved = true;
  }
  if (params.query?.trim()) {
    where.content = { contains: params.query.trim(), mode: "insensitive" };
  }

  return prisma.conversationMemory.findMany({
    where,
    include: {
      project: { select: { id: true, name: true } },
    },
    orderBy: [{ importance: "desc" }, { createdAt: "desc" }],
    take: Math.min(Math.max(params.limit ?? 100, 1), 200),
  });
}

export async function updateMemoryEntry(params: {
  id: string;
  userId: string;
  organizationId: string;
  content?: string;
  importance?: number;
  approved?: boolean;
  enabled?: boolean;
  key?: string | null;
  ttlHours?: number | null;
}) {
  const existing = await prisma.conversationMemory.findFirst({
    where: { id: params.id },
  });
  if (!existing) {
    throw new MemoryAccessError("Memory not found.", 404);
  }
  if (existing.organizationId && existing.organizationId !== params.organizationId) {
    throw new MemoryAccessError("Forbidden: cross-organization access denied.", 403);
  }

  if (existing.projectId) {
    await assertProjectAccess(params.userId, params.organizationId, existing.projectId, "write");
  } else if (existing.userId !== params.userId) {
    throw new MemoryAccessError("Forbidden: cannot modify another user's memory.", 403);
  }

  const policy = await getOrCreateMemoryPolicy(params.userId, params.organizationId);
  const nextContent = params.content?.trim() || existing.content;
  const nextImportance =
    typeof params.importance === "number" ? Math.max(1, Math.min(10, Math.round(params.importance))) : existing.importance;
  const nextApproved = typeof params.approved === "boolean" ? params.approved : existing.approved;
  const nextEnabled = typeof params.enabled === "boolean" ? params.enabled : existing.enabled;

  const updated = await prisma.conversationMemory.update({
    where: { id: existing.id },
    data: {
      content: nextContent,
      importance: nextImportance,
      approved: nextApproved,
      enabled: nextEnabled,
      ...(params.key !== undefined ? { key: params.key?.trim() || null } : {}),
      ...(typeof params.ttlHours === "number"
        ? { expiresAt: new Date(Date.now() + params.ttlHours * 3600_000) }
        : {}),
    },
  });

  if (updated.approved && updated.enabled && policy.semanticSearchEnabled) {
    const vectorId = await syncMemoryVector({
      organizationId: params.organizationId,
      memoryId: updated.id,
      userId: updated.userId,
      scope: updated.scope,
      projectId: updated.projectId,
      content: updated.content,
      importance: updated.importance,
    });
    if (vectorId && vectorId !== updated.vectorId) {
      await prisma.conversationMemory.update({
        where: { id: updated.id },
        data: { vectorId },
      });
    }
  } else {
    await deleteMemoryVectors(params.organizationId, [updated.id], [updated.vectorId]);
  }

  return updated;
}

export async function deleteMemoryEntry(params: {
  id: string;
  userId: string;
  organizationId: string;
}): Promise<void> {
  const existing = await prisma.conversationMemory.findFirst({
    where: { id: params.id },
  });
  if (!existing) {
    throw new MemoryAccessError("Memory not found.", 404);
  }
  if (existing.organizationId && existing.organizationId !== params.organizationId) {
    throw new MemoryAccessError("Forbidden: cross-organization access denied.", 403);
  }
  if (existing.projectId) {
    await assertProjectAccess(params.userId, params.organizationId, existing.projectId, "write");
  } else if (existing.userId !== params.userId) {
    throw new MemoryAccessError("Forbidden: cannot delete another user's memory.", 403);
  }

  await deleteMemoryVectors(params.organizationId, [existing.id], [existing.vectorId]);
  await prisma.conversationMemory.delete({ where: { id: existing.id } });
}

export async function purgeMemoriesForUser(params: {
  userId: string;
  organizationId: string;
  scope?: string | null;
  projectId?: string | null;
}): Promise<number> {
  if (params.projectId) {
    await assertProjectAccess(params.userId, params.organizationId, params.projectId, "write");
  }

  const rows = await prisma.conversationMemory.findMany({
    where: {
      ...(params.projectId ? { projectId: params.projectId } : { userId: params.userId }),
      ...(params.scope ? { scope: params.scope } : {}),
    },
    select: { id: true, vectorId: true },
  });

  await deleteMemoryVectors(
    params.organizationId,
    rows.map((r) => r.id),
    rows.map((r) => r.vectorId),
  );

  const res = await prisma.conversationMemory.deleteMany({
    where: { id: { in: rows.map((r) => r.id) } },
  });
  return res.count;
}

function tokenizeQuery(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 2),
    ),
  );
}

export async function searchMemoriesSemanticHybrid(params: {
  userId: string;
  organizationId: string;
  query: string;
  conversationId?: string | null;
  projectId?: string | null;
  scope?: string | null;
  limit?: number;
}) {
  const policy = await getOrCreateMemoryPolicy(params.userId, params.organizationId);
  if (!policy.memoryEnabled) {
    return [];
  }

  await pruneExpiredMemories({ organizationId: params.organizationId, userId: params.userId });

  if (params.projectId) {
    await assertProjectAccess(params.userId, params.organizationId, params.projectId, "read");
  }

  const limit = Math.min(Math.max(params.limit ?? 8, 1), 30);

  // Determine project IDs this user is authorized to read
  const accessibleProjects = await prisma.project.findMany({
    where: {
      organizationId: params.organizationId,
      OR: [{ ownerId: params.userId }, { members: { some: { userId: params.userId } } }],
    },
    select: { id: true },
  });
  const accessibleProjectIds = accessibleProjects.map((p) => p.id);

  // Pull semantic vector scores from Qdrant when enabled
  const vectorScores = new Map<string, number>();
  if (policy.semanticSearchEnabled && params.query.trim().length >= 2) {
    try {
      const res = await fetch(`${aiServiceUrl()}/api/v1/vector-search/hybrid-search`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          collection: vectorCollectionForOrg(params.organizationId),
          query: params.query,
          top_k: limit * 3,
          score_threshold: 0.0,
          embed_model: "auto",
        }),
        signal: AbortSignal.timeout(4_000),
      });
      if (res.ok) {
        const payload = (await res.json()) as {
          hits?: Array<{ score?: number; metadata?: Record<string, unknown> }>;
        };
        for (const h of payload.hits ?? []) {
          const memId = h.metadata?.memoryId ? String(h.metadata.memoryId) : "";
          if (memId) {
            vectorScores.set(memId, Math.max(vectorScores.get(memId) ?? 0, Number(h.score ?? 0)));
          }
        }
      }
    } catch {
      // Fall back seamlessly to PostgreSQL lexical + importance retrieval
    }
  }

  const now = new Date();
  const scopeFilter: Prisma.ConversationMemoryWhereInput[] = [];
  if (params.conversationId) scopeFilter.push({ conversationId: params.conversationId });
  if (params.projectId) {
    scopeFilter.push({ projectId: params.projectId });
  } else if (accessibleProjectIds.length > 0) {
    scopeFilter.push({ projectId: { in: accessibleProjectIds } });
  }
  scopeFilter.push({ scope: "long_term" }, { scope: "agent" }, { scope: "working" }, { scope: "session" });

  const candidates = await prisma.conversationMemory.findMany({
    where: {
      approved: true,
      enabled: true,
      AND: [
        { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        { OR: [{ organizationId: params.organizationId }, { organizationId: null }] },
        params.projectId
          ? { projectId: params.projectId }
          : {
              OR: [
                { userId: params.userId },
                ...(accessibleProjectIds.length > 0 ? [{ projectId: { in: accessibleProjectIds } }] : []),
              ],
            },
        ...(params.scope ? [{ scope: params.scope }] : [{ OR: scopeFilter }]),
      ],
    },
    orderBy: [{ importance: "desc" }, { createdAt: "desc" }],
    take: 80,
  });

  if (candidates.length === 0) return [];

  const terms = tokenizeQuery(params.query);
  const scored = candidates.map((m) => {
    const lower = m.content.toLowerCase();
    const lexicalHits = terms.reduce((acc, term) => acc + (lower.includes(term) ? 1 : 0), 0);
    const semanticScore = vectorScores.get(m.id) ?? 0;
    const scopeBonus = m.scope === "session" || m.scope === "working" ? 1.5 : m.scope === "project" ? 1.2 : 0.8;
    const score = lexicalHits * 5 + semanticScore * 18 + m.importance * 0.7 + scopeBonus;
    return { item: m, score, matched: lexicalHits > 0 || semanticScore > 0 || terms.length === 0 };
  });

  scored.sort((a, b) => b.score - a.score);
  const picked = scored.filter((s) => s.matched).slice(0, limit);
  const finalList = (picked.length > 0 ? picked : scored.slice(0, Math.min(limit, 3))).map((s) => s.item);

  if (finalList.length > 0) {
    await prisma.conversationMemory
      .updateMany({
        where: { id: { in: finalList.map((m) => m.id) } },
        data: { lastAccessedAt: now },
      })
      .catch(() => undefined);
  }

  return finalList;
}
