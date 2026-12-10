import crypto from "node:crypto";
import type { Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { assertProjectAccess } from "@/lib/memory-service";

export class GraphAccessError extends Error {
  status: number;
  constructor(message: string, status = 403) {
    super(message);
    this.status = status;
  }
}

function normalizeToken(val: string): string {
  return val.trim().toLowerCase().replace(/\s+/g, " ");
}

function vectorCollectionForOrgKg(organizationId: string): string {
  const safe = organizationId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
  return `nexus_kg_${safe || "default"}`;
}

function deterministicUuidForEntity(entityId: string): string {
  const hex = crypto.createHash("sha256").update(`kg:${entityId}`).digest("hex").slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function aiServiceUrl(): string {
  return (process.env.AI_SERVICE_URL ?? "http://127.0.0.1:8001").replace(/\/$/, "");
}

async function syncEntityVector(entity: {
  id: string;
  label: string;
  category: string;
  attributes: unknown;
  organizationId: string;
  projectId: string | null;
}): Promise<string | null> {
  const vectorId = deterministicUuidForEntity(entity.id);
  const attrText = entity.attributes && typeof entity.attributes === "object" ? JSON.stringify(entity.attributes) : "";
  const docText = `${entity.label} (${entity.category}) ${attrText}`.trim();

  try {
    const res = await fetch(`${aiServiceUrl()}/api/v1/vector-search/index`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        collection: vectorCollectionForOrgKg(entity.organizationId),
        documents: [docText],
        ids: [vectorId],
        embed_model: "auto",
        metadata: [
          {
            entityId: entity.id,
            organizationId: entity.organizationId,
            projectId: entity.projectId ?? "",
            category: entity.category,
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

async function deleteEntityVector(organizationId: string, entityId: string, vectorId?: string | null): Promise<void> {
  const ids = Array.from(new Set([vectorId, deterministicUuidForEntity(entityId)].filter((v): v is string => Boolean(v))));
  if (ids.length === 0) return;
  try {
    await fetch(`${aiServiceUrl()}/api/v1/vector-search/delete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        collection: vectorCollectionForOrgKg(organizationId),
        ids,
      }),
      signal: AbortSignal.timeout(4_000),
    });
  } catch {
    // Non-fatal
  }
}

async function authorizedProjectIdsForUser(userId: string, organizationId: string): Promise<string[]> {
  const projects = await prisma.project.findMany({
    where: {
      organizationId,
      OR: [{ ownerId: userId }, { members: { some: { userId } } }],
    },
    select: { id: true },
  });
  return projects.map((p) => p.id);
}

function mergeJsonAttributes(existing: unknown, incoming?: Record<string, unknown>): Record<string, unknown> {
  const base = existing && typeof existing === "object" && !Array.isArray(existing) ? (existing as Record<string, unknown>) : {};
  const add = incoming && typeof incoming === "object" && !Array.isArray(incoming) ? incoming : {};
  return { ...base, ...add };
}

export async function createOrMergeEntity(params: {
  organizationId: string;
  userId: string;
  label: string;
  category: string;
  attributes?: Record<string, unknown>;
  source?: string;
  sourceDocumentId?: string | null;
  confidence?: number;
  projectId?: string | null;
}) {
  if (params.projectId) {
    await assertProjectAccess(params.userId, params.organizationId, params.projectId, "write");
  }

  const label = params.label.trim();
  const normalizedLabel = normalizeToken(label);
  const category = params.category.trim().toLowerCase() || "concept";
  if (!normalizedLabel) {
    throw new GraphAccessError("Entity label is required.", 400);
  }

  const confidence =
    typeof params.confidence === "number" && Number.isFinite(params.confidence)
      ? Math.max(0, Math.min(1, params.confidence))
      : 0.85;

  const existing = await prisma.knowledgeEntity.findUnique({
    where: {
      organizationId_normalizedLabel_category: {
        organizationId: params.organizationId,
        normalizedLabel,
        category,
      },
    },
  });

  if (existing) {
    if (existing.projectId && existing.projectId !== params.projectId) {
      await assertProjectAccess(params.userId, params.organizationId, existing.projectId, "write");
    }
    const mergedAttributes = mergeJsonAttributes(existing.attributes, params.attributes);
    const updated = await prisma.knowledgeEntity.update({
      where: { id: existing.id },
      data: {
        label,
        attributes: mergedAttributes as Prisma.InputJsonValue,
        source: params.source?.trim() || existing.source,
        sourceDocumentId: params.sourceDocumentId ?? existing.sourceDocumentId,
        confidence: Math.max(existing.confidence, confidence),
      },
    });
    const vectorId = await syncEntityVector(updated);
    if (vectorId && vectorId !== updated.vectorId) {
      await prisma.knowledgeEntity.update({ where: { id: updated.id }, data: { vectorId } }).catch(() => undefined);
    }
    return { entity: updated, deduplicated: true };
  }

  const created = await prisma.knowledgeEntity.create({
    data: {
      label,
      normalizedLabel,
      category,
      attributes: (params.attributes ?? {}) as Prisma.InputJsonValue,
      source: params.source?.trim() || "user",
      sourceDocumentId: params.sourceDocumentId ?? null,
      confidence,
      organizationId: params.organizationId,
      projectId: params.projectId ?? null,
      createdById: params.userId,
    },
  });

  const vectorId = await syncEntityVector(created);
  if (vectorId) {
    const withVec = await prisma.knowledgeEntity.update({
      where: { id: created.id },
      data: { vectorId },
    });
    return { entity: withVec, deduplicated: false };
  }

  return { entity: created, deduplicated: false };
}

export async function listAndSearchEntities(params: {
  organizationId: string;
  userId: string;
  query?: string | null;
  category?: string | null;
  projectId?: string | null;
  limit?: number;
}) {
  if (params.projectId) {
    await assertProjectAccess(params.userId, params.organizationId, params.projectId, "read");
  }
  const allowedProjects = await authorizedProjectIdsForUser(params.userId, params.organizationId);

  const projectScopeFilter: Prisma.KnowledgeEntityWhereInput = params.projectId
    ? { projectId: params.projectId }
    : {
        OR: [
          { projectId: null },
          ...(allowedProjects.length > 0 ? [{ projectId: { in: allowedProjects } }] : []),
        ],
      };

  const where: Prisma.KnowledgeEntityWhereInput = {
    organizationId: params.organizationId,
    AND: [
      projectScopeFilter,
      ...(params.category?.trim() ? [{ category: params.category.trim().toLowerCase() }] : []),
      ...(params.query?.trim()
        ? [
            {
              OR: [
                { label: { contains: params.query.trim(), mode: "insensitive" as const } },
                { category: { contains: params.query.trim(), mode: "insensitive" as const } },
                { source: { contains: params.query.trim(), mode: "insensitive" as const } },
              ],
            },
          ]
        : []),
    ],
  };

  return prisma.knowledgeEntity.findMany({
    where,
    include: {
      _count: { select: { outgoing: true, incoming: true } },
    },
    orderBy: [{ updatedAt: "desc" }],
    take: Math.min(Math.max(params.limit ?? 80, 1), 250),
  });
}

export async function updateEntity(params: {
  id: string;
  organizationId: string;
  userId: string;
  label?: string;
  category?: string;
  attributes?: Record<string, unknown>;
  source?: string;
  confidence?: number;
}) {
  const existing = await prisma.knowledgeEntity.findFirst({
    where: { id: params.id, organizationId: params.organizationId },
  });
  if (!existing) {
    throw new GraphAccessError("Entity not found.", 404);
  }
  if (existing.projectId) {
    await assertProjectAccess(params.userId, params.organizationId, existing.projectId, "write");
  }

  const nextLabel = params.label?.trim() || existing.label;
  const nextCategory = params.category?.trim().toLowerCase() || existing.category;

  const updated = await prisma.knowledgeEntity.update({
    where: { id: existing.id },
    data: {
      label: nextLabel,
      normalizedLabel: normalizeToken(nextLabel),
      category: nextCategory,
      ...(params.attributes ? { attributes: mergeJsonAttributes(existing.attributes, params.attributes) as Prisma.InputJsonValue } : {}),
      ...(params.source?.trim() ? { source: params.source.trim() } : {}),
      ...(typeof params.confidence === "number" ? { confidence: Math.max(0, Math.min(1, params.confidence)) } : {}),
    },
  });

  await syncEntityVector(updated);
  return updated;
}

export async function deleteEntity(params: {
  id: string;
  organizationId: string;
  userId: string;
}) {
  const existing = await prisma.knowledgeEntity.findFirst({
    where: { id: params.id, organizationId: params.organizationId },
  });
  if (!existing) {
    throw new GraphAccessError("Entity not found.", 404);
  }
  if (existing.projectId) {
    await assertProjectAccess(params.userId, params.organizationId, existing.projectId, "write");
  }
  await deleteEntityVector(params.organizationId, existing.id, existing.vectorId);
  await prisma.knowledgeEntity.delete({ where: { id: existing.id } });
}

export async function createRelationship(params: {
  organizationId: string;
  userId: string;
  subjectId: string;
  predicate: string;
  objectId: string;
  attributes?: Record<string, unknown>;
  source?: string;
  confidence?: number;
  projectId?: string | null;
}) {
  if (params.projectId) {
    await assertProjectAccess(params.userId, params.organizationId, params.projectId, "write");
  }
  if (params.subjectId === params.objectId) {
    throw new GraphAccessError("Self-referential relationships require distinct subject and object entities.", 400);
  }

  const [subject, object] = await Promise.all([
    prisma.knowledgeEntity.findFirst({ where: { id: params.subjectId, organizationId: params.organizationId } }),
    prisma.knowledgeEntity.findFirst({ where: { id: params.objectId, organizationId: params.organizationId } }),
  ]);

  if (!subject || !object) {
    throw new GraphAccessError("Both subject and object entities must exist in your organization.", 404);
  }
  if (subject.projectId) {
    await assertProjectAccess(params.userId, params.organizationId, subject.projectId, "write");
  }
  if (object.projectId) {
    await assertProjectAccess(params.userId, params.organizationId, object.projectId, "write");
  }

  const predicate = params.predicate.trim();
  const normalizedPredicate = normalizeToken(predicate);
  if (!normalizedPredicate) {
    throw new GraphAccessError("Relationship predicate is required.", 400);
  }

  const confidence =
    typeof params.confidence === "number" && Number.isFinite(params.confidence)
      ? Math.max(0, Math.min(1, params.confidence))
      : 0.85;

  const existing = await prisma.knowledgeRelationship.findUnique({
    where: {
      organizationId_subjectId_normalizedPredicate_objectId: {
        organizationId: params.organizationId,
        subjectId: subject.id,
        normalizedPredicate,
        objectId: object.id,
      },
    },
    include: {
      subject: true,
      object: true,
    },
  });

  if (existing) {
    const updated = await prisma.knowledgeRelationship.update({
      where: { id: existing.id },
      data: {
        predicate,
        attributes: mergeJsonAttributes(existing.attributes, params.attributes) as Prisma.InputJsonValue,
        source: params.source?.trim() || existing.source,
        confidence: Math.max(existing.confidence, confidence),
      },
      include: { subject: true, object: true },
    });
    return { relationship: updated, deduplicated: true };
  }

  const created = await prisma.knowledgeRelationship.create({
    data: {
      subjectId: subject.id,
      predicate,
      normalizedPredicate,
      objectId: object.id,
      attributes: (params.attributes ?? {}) as Prisma.InputJsonValue,
      source: params.source?.trim() || "user",
      confidence,
      organizationId: params.organizationId,
      projectId: params.projectId ?? subject.projectId ?? object.projectId ?? null,
      createdById: params.userId,
    },
    include: { subject: true, object: true },
  });

  return { relationship: created, deduplicated: false };
}

export async function listRelationships(params: {
  organizationId: string;
  userId: string;
  query?: string | null;
  projectId?: string | null;
  limit?: number;
}) {
  if (params.projectId) {
    await assertProjectAccess(params.userId, params.organizationId, params.projectId, "read");
  }
  const allowedProjects = await authorizedProjectIdsForUser(params.userId, params.organizationId);

  const where: Prisma.KnowledgeRelationshipWhereInput = {
    organizationId: params.organizationId,
    AND: [
      params.projectId
        ? { projectId: params.projectId }
        : {
            OR: [
              { projectId: null },
              ...(allowedProjects.length > 0 ? [{ projectId: { in: allowedProjects } }] : []),
            ],
          },
      ...(params.query?.trim()
        ? [
            {
              OR: [
                { predicate: { contains: params.query.trim(), mode: "insensitive" as const } },
                { subject: { label: { contains: params.query.trim(), mode: "insensitive" as const } } },
                { object: { label: { contains: params.query.trim(), mode: "insensitive" as const } } },
              ],
            },
          ]
        : []),
    ],
  };

  return prisma.knowledgeRelationship.findMany({
    where,
    include: {
      subject: true,
      object: true,
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(params.limit ?? 100, 1), 300),
  });
}

export async function deleteRelationship(params: {
  id: string;
  organizationId: string;
  userId: string;
}) {
  const existing = await prisma.knowledgeRelationship.findFirst({
    where: { id: params.id, organizationId: params.organizationId },
  });
  if (!existing) {
    throw new GraphAccessError("Relationship not found.", 404);
  }
  if (existing.projectId) {
    await assertProjectAccess(params.userId, params.organizationId, existing.projectId, "write");
  }
  await prisma.knowledgeRelationship.delete({ where: { id: existing.id } });
}

export async function getEntityNeighbors(params: {
  entityId: string;
  organizationId: string;
  userId: string;
  depth?: number;
}) {
  const depth = Math.min(Math.max(params.depth ?? 1, 1), 2);
  const root = await prisma.knowledgeEntity.findFirst({
    where: { id: params.entityId, organizationId: params.organizationId },
  });
  if (!root) {
    throw new GraphAccessError("Entity not found.", 404);
  }
  if (root.projectId) {
    await assertProjectAccess(params.userId, params.organizationId, root.projectId, "read");
  }

  const visited = new Set<string>([root.id]);
  let frontier = [root.id];
  const neighbors: Array<{
    hop: number;
    direction: "outgoing" | "incoming";
    relationshipId: string;
    predicate: string;
    confidence: number;
    source: string;
    entity: typeof root;
  }> = [];

  for (let hop = 1; hop <= depth; hop++) {
    if (frontier.length === 0) break;
    const rels = await prisma.knowledgeRelationship.findMany({
      where: {
        organizationId: params.organizationId,
        OR: [{ subjectId: { in: frontier } }, { objectId: { in: frontier } }],
      },
      include: { subject: true, object: true },
    });

    const nextFrontier: string[] = [];
    for (const rel of rels) {
      if (frontier.includes(rel.subjectId)) {
        neighbors.push({
          hop,
          direction: "outgoing",
          relationshipId: rel.id,
          predicate: rel.predicate,
          confidence: rel.confidence,
          source: rel.source,
          entity: rel.object,
        });
        if (!visited.has(rel.object.id)) {
          visited.add(rel.object.id);
          nextFrontier.push(rel.object.id);
        }
      } else if (frontier.includes(rel.objectId)) {
        neighbors.push({
          hop,
          direction: "incoming",
          relationshipId: rel.id,
          predicate: rel.predicate,
          confidence: rel.confidence,
          source: rel.source,
          entity: rel.subject,
        });
        if (!visited.has(rel.subject.id)) {
          visited.add(rel.subject.id);
          nextFrontier.push(rel.subject.id);
        }
      }
    }
    frontier = nextFrontier;
  }

  return { root, neighbors };
}

export async function getGraphStats(params: {
  organizationId: string;
  userId: string;
  projectId?: string | null;
}) {
  if (params.projectId) {
    await assertProjectAccess(params.userId, params.organizationId, params.projectId, "read");
  }
  const allowedProjects = await authorizedProjectIdsForUser(params.userId, params.organizationId);

  const entityWhere: Prisma.KnowledgeEntityWhereInput = {
    organizationId: params.organizationId,
    ...(params.projectId
      ? { projectId: params.projectId }
      : {
          OR: [
            { projectId: null },
            ...(allowedProjects.length > 0 ? [{ projectId: { in: allowedProjects } }] : []),
          ],
        }),
  };

  const relWhere: Prisma.KnowledgeRelationshipWhereInput = {
    organizationId: params.organizationId,
    ...(params.projectId
      ? { projectId: params.projectId }
      : {
          OR: [
            { projectId: null },
            ...(allowedProjects.length > 0 ? [{ projectId: { in: allowedProjects } }] : []),
          ],
        }),
  };

  const [totalEntities, totalRelationships, byCategory, byPredicate, sourcesCount] = await Promise.all([
    prisma.knowledgeEntity.count({ where: entityWhere }),
    prisma.knowledgeRelationship.count({ where: relWhere }),
    prisma.knowledgeEntity.groupBy({
      by: ["category"],
      where: entityWhere,
      _count: { category: true },
      orderBy: { _count: { category: "desc" } },
    }),
    prisma.knowledgeRelationship.groupBy({
      by: ["predicate"],
      where: relWhere,
      _count: { predicate: true },
      orderBy: { _count: { predicate: "desc" } },
      take: 12,
    }),
    prisma.knowledgeEntity.findMany({
      where: entityWhere,
      distinct: ["source"],
      select: { source: true },
    }),
  ]);

  return {
    totalEntities,
    totalRelationships,
    categoriesCount: byCategory.length,
    sourcesCount: sourcesCount.length,
    categories: byCategory.map((c) => ({ category: c.category, count: c._count.category })),
    predicates: byPredicate.map((p) => ({ predicate: p.predicate, count: p._count.predicate })),
  };
}
