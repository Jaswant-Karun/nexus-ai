export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { deleteKnowledgeDocumentWithCleanup } from "@/lib/document-pipeline";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const doc = await prisma.knowledgeDocument.findFirst({
    where: { id, organizationId: auth.user.orgId },
    include: {
      chunks: {
        orderBy: { chunkIndex: "asc" },
        take: 25,
        select: { id: true, vectorId: true, chunkIndex: true, text: true, tokenCount: true, metadata: true },
      },
      storageFile: {
        select: {
          id: true,
          virusScanStatus: true,
          aiSummary: true,
          aiJobs: { orderBy: { createdAt: "asc" } },
        },
      },
    },
  });

  if (!doc) {
    return NextResponse.json({ success: false, error: "Document not found." }, { status: 404 });
  }

  return NextResponse.json({
    success: true,
    data: {
      ...doc,
      processedAt: doc.processedAt?.toISOString() ?? null,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
    },
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const deleted = await deleteKnowledgeDocumentWithCleanup(id, auth.user.orgId);
  if (!deleted) {
    return NextResponse.json({ success: false, error: "Document not found." }, { status: 404 });
  }

  return NextResponse.json({ success: true, deletedId: id });
}
