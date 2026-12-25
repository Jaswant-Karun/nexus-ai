export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  ingestDocumentToPostgresAndQdrant,
  normalizeMimeType,
  saveUploadedDocumentRecord,
  scanUploadedBuffer,
} from "@/lib/document-pipeline";
import { processPendingAiJobs, scheduleBackgroundJobRunner } from "@/lib/ai-job-worker";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const user = auth.user;

  try {
    const search = req.nextUrl.searchParams.get("q")?.trim();
    const status = req.nextUrl.searchParams.get("status")?.trim();
    const limitParam = Number.parseInt(req.nextUrl.searchParams.get("limit") ?? "100", 10);
    const take = Number.isFinite(limitParam) ? Math.min(200, Math.max(1, limitParam)) : 100;

    const docs = await prisma.knowledgeDocument.findMany({
      where: {
        organizationId: user.orgId,
        ...(search ? { title: { contains: search, mode: "insensitive" as const } } : {}),
        ...(status ? { status } : {}),
      },
      include: {
        storageFile: {
          select: {
            id: true,
            virusScanStatus: true,
            aiSummary: true,
            aiJobs: {
              orderBy: { createdAt: "asc" },
              select: {
                id: true,
                jobType: true,
                status: true,
                progress: true,
                attempts: true,
                maxAttempts: true,
                errorMessage: true,
                nextRetryAt: true,
                completedAt: true,
              },
            },
          },
        },
        _count: { select: { chunks: true } },
      },
      orderBy: { createdAt: "desc" },
      take,
    });

    const formatted = docs.map((d) => ({
      id: d.id,
      title: d.title,
      sourceUrl: d.sourceUrl,
      mimeType: d.mimeType,
      status: d.status,
      chunkCount: Math.max(d.chunkCount, d._count.chunks),
      sizeBytes: d.sizeBytes,
      checksum: d.checksum,
      ocrUsed: d.ocrUsed,
      errorMessage: d.errorMessage,
      retryCount: d.retryCount,
      metadata: d.metadata,
      storageFileId: d.storageFileId,
      aiSummary: d.storageFile?.aiSummary ?? null,
      virusScanStatus: d.storageFile?.virusScanStatus ?? null,
      jobs: d.storageFile?.aiJobs ?? [],
      processedAt: d.processedAt?.toISOString() ?? null,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    }));

    return NextResponse.json({ success: true, data: formatted });
  } catch (err) {
    console.error("[knowledge GET]", err);
    return NextResponse.json({ success: false, error: "Failed to load knowledge documents." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
  if (!auth.ok) return auth.response;
  const user = auth.user;

  const rate = checkRateLimit(`knowledge-upload:${user.sub}`, 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { success: false, error: `Document upload rate limit exceeded. Retry in ${rate.retryAfterSeconds}s.` },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } },
    );
  }

  try {
    const contentType = req.headers.get("content-type") ?? "";
    const processNow = req.nextUrl.searchParams.get("processNow") === "true";

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      const folderId = typeof formData.get("folderId") === "string" ? String(formData.get("folderId")) : null;
      const syncFlag = processNow || formData.get("processNow") === "true";

      if (!(file instanceof File)) {
        return NextResponse.json({ success: false, error: "A file field is required." }, { status: 400 });
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      const normMime = normalizeMimeType(file.name, file.type);
      const preScan = scanUploadedBuffer(buffer, file.name, normMime);
      if (preScan.status === "INFECTED") {
        return NextResponse.json(
          { success: false, error: `Security scan blocked upload: ${preScan.findings.join("; ")}` },
          { status: 400 },
        );
      }

      const { storageFile, knowledgeDoc } = await saveUploadedDocumentRecord({
        filename: file.name,
        mimeType: normMime,
        buffer,
        organizationId: user.orgId,
        userId: user.sub,
        folderId,
      });

      if (syncFlag) {
        for (let pass = 0; pass < 4; pass++) {
          const run = await processPendingAiJobs(10, true);
          if (run.processed === 0) break;
        }
      } else {
        scheduleBackgroundJobRunner();
      }

      const latest = await prisma.knowledgeDocument.findUnique({ where: { id: knowledgeDoc.id } });
      return NextResponse.json(
        {
          success: true,
          data: {
            ...(latest ?? knowledgeDoc),
            storageFileId: storageFile.id,
          },
        },
        { status: 201 },
      );
    }

    const body = (await req.json().catch(() => null)) as {
      title?: string;
      mimeType?: string;
      sourceUrl?: string;
      content?: string;
      contentBase64?: string;
      processNow?: boolean;
    } | null;

    const title = body?.title?.trim();
    if (!title) {
      return NextResponse.json({ success: false, error: "title is required" }, { status: 400 });
    }

    const rawMime = normalizeMimeType(title, body?.mimeType ?? "text/plain");
    let buffer: Buffer | undefined;
    if (typeof body?.contentBase64 === "string" && body.contentBase64.length > 0) {
      const cleanedB64 = body.contentBase64.includes(",") ? body.contentBase64.split(",").pop() ?? "" : body.contentBase64;
      buffer = Buffer.from(cleanedB64, "base64");
    } else if (typeof body?.content === "string" && body.content.trim().length > 0) {
      buffer = Buffer.from(body.content, "utf8");
    }

    if (buffer) {
      const preScan = scanUploadedBuffer(buffer, title, rawMime);
      if (preScan.status === "INFECTED") {
        return NextResponse.json(
          { success: false, error: `Security scan blocked upload: ${preScan.findings.join("; ")}` },
          { status: 400 },
        );
      }

      const { knowledgeDoc } = await saveUploadedDocumentRecord({
        filename: title,
        mimeType: rawMime,
        buffer,
        organizationId: user.orgId,
        userId: user.sub,
      });

      if (processNow || body?.processNow) {
        for (let pass = 0; pass < 4; pass++) {
          const run = await processPendingAiJobs(10, true);
          if (run.processed === 0) break;
        }
      } else {
        scheduleBackgroundJobRunner();
      }

      const latest = await prisma.knowledgeDocument.findUnique({ where: { id: knowledgeDoc.id } });
      return NextResponse.json({ success: true, data: latest ?? knowledgeDoc }, { status: 201 });
    }

    // Metadata-only fallback when source content isn't supplied yet
    const doc = await prisma.knowledgeDocument.create({
      data: {
        title,
        mimeType: rawMime,
        sourceUrl: body?.sourceUrl ?? null,
        status: "PENDING",
        organizationId: user.orgId,
      },
    });
    if (body?.content && processNow) {
      await ingestDocumentToPostgresAndQdrant({
        documentId: doc.id,
        organizationId: user.orgId,
        title: doc.title,
        mimeType: doc.mimeType,
        rawText: body.content,
        sourceUrl: doc.sourceUrl,
      });
    }
    return NextResponse.json({ success: true, data: doc }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to ingest document";
    const status = message.includes("exceeds") ? 413 : message.includes("Unsupported") || message.includes("Invalid") || message.includes("empty") || message.includes("blocked") ? 400 : 500;
    return NextResponse.json({ success: false, error: message }, { status });
  }
}
