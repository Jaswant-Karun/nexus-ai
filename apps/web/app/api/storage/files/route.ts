import { NextRequest, NextResponse } from "next/server";
import { unlink } from "node:fs/promises";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { deleteVectorsFromQdrant, resolveStorageDiskPath } from "@/lib/document-pipeline";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;
    const user = auth.user;

    const { searchParams } = req.nextUrl;
    const folderId  = searchParams.get("folderId") ?? undefined;
    const search    = searchParams.get("q") ?? undefined;
    const trashed   = searchParams.get("trashed") === "true";
    const starred   = searchParams.get("starred") === "true";
    const category  = searchParams.get("category") ?? undefined;
    const page      = Math.max(1, parseInt(searchParams.get("page") ?? "1"));
    const pageSize  = Math.min(100, parseInt(searchParams.get("pageSize") ?? "50"));

    const where = {
      organizationId: user.orgId,
      isTrashed: trashed,
      ...(starred              && { isStarred: true }),
      ...(folderId !== undefined && !trashed && !starred && { folderId: folderId || null }),
      ...(category             && { category }),
      ...(search               && {
        name: { contains: search, mode: "insensitive" as const },
      }),
    };

    const [files, total] = await Promise.all([
      prisma.storageFile.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true, name: true, originalName: true, mimeType: true, category: true,
          sizeBytes: true, storageUrl: true, thumbnailUrl: true,
          folderId: true, folderPath: true, isStarred: true, isTrashed: true, trashedAt: true,
          checksum: true, virusScanStatus: true, downloadCount: true, tags: true,
          aiSummary: true, aiKeywords: true, organizationId: true, uploadedById: true,
          createdAt: true, updatedAt: true,
          _count: { select: { versions: true } },
        },
      }),
      prisma.storageFile.count({ where }),
    ]);

    const mapped = files.map((f) => ({
      ...f,
      sizeBytes: Number(f.sizeBytes),
      versionCount: f._count.versions,
      virusScanStatus: f.virusScanStatus.toLowerCase(),
      orgId: f.organizationId,
      uploadedById: f.uploadedById,
      createdAt: f.createdAt.toISOString(),
      updatedAt: f.updatedAt.toISOString(),
      trashedAt: f.trashedAt?.toISOString() ?? undefined,
    }));

    return NextResponse.json({ success: true, data: mapped, total, page, pageSize });
  } catch (err) {
    console.error("[storage/files GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;
    const user = auth.user;

    const { ids, permanent } = (await req.json()) as { ids: string[]; permanent?: boolean };
    if (!ids?.length) return NextResponse.json({ success: false, error: "No file IDs provided" }, { status: 400 });

    if (permanent) {
      const filesToDelete = await prisma.storageFile.findMany({
        where: { id: { in: ids }, organizationId: user.orgId },
        include: {
          knowledgeDocs: {
            include: { chunks: { select: { vectorId: true } } },
          },
        },
      });

      for (const f of filesToDelete) {
        for (const kdoc of f.knowledgeDocs) {
          const vectorIds = kdoc.chunks.map((c) => c.vectorId);
          await deleteVectorsFromQdrant(user.orgId, kdoc.id, vectorIds);
          await prisma.knowledgeChunk.deleteMany({ where: { documentId: kdoc.id } });
          await prisma.knowledgeDocument.delete({ where: { id: kdoc.id } }).catch(() => undefined);
        }
      }

      await prisma.storageFile.deleteMany({
        where: { id: { in: ids }, organizationId: user.orgId },
      });

      for (const f of filesToDelete) {
        const stillReferenced = await prisma.storageFile.count({ where: { storageUrl: f.storageUrl } });
        if (stillReferenced === 0) {
          const diskPath = await resolveStorageDiskPath(user.orgId, f.storageUrl);
          await unlink(diskPath).catch(() => undefined);
        }
      }
    } else {
      await prisma.storageFile.updateMany({
        where: { id: { in: ids }, organizationId: user.orgId },
        data: { isTrashed: true, trashedAt: new Date() },
      });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[storage/files DELETE]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;
    const user = auth.user;

    const { id, action, ...data } = await req.json() as {
      id: string;
      action: "star" | "unstar" | "restore" | "rename" | "move" | "tag";
      [key: string]: unknown;
    };

    const baseWhere = { id, organizationId: user.orgId };

    let update: Record<string, unknown> = {};
    if (action === "star")    update = { isStarred: true };
    if (action === "unstar")  update = { isStarred: false };
    if (action === "restore") update = { isTrashed: false, trashedAt: null };
    if (action === "rename")  update = { name: data.name };
    if (action === "move")    update = { folderId: data.folderId ?? null, folderPath: data.folderPath ?? "/" };
    if (action === "tag")     update = { tags: data.tags };

    const file = await prisma.storageFile.update({ where: baseWhere, data: update });

    return NextResponse.json({ success: true, data: { ...file, sizeBytes: Number(file.sizeBytes) } });
  } catch (err) {
    console.error("[storage/files PATCH]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
