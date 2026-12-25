export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { getMimeCategory } from "@/lib/storage";
import {
  normalizeMimeType,
  scanUploadedBuffer,
  UPLOAD_DIR,
} from "@/lib/document-pipeline";
import { scheduleBackgroundJobRunner } from "@/lib/ai-job-worker";
import crypto from "node:crypto";
import path from "node:path";
import { writeFile, mkdir } from "node:fs/promises";

const MAX_SIZE = parseInt(process.env.MAX_UPLOAD_SIZE_BYTES ?? String(500 * 1024 * 1024), 10);

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
  if (!auth.ok) return auth.response;
  const user = auth.user;

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const folderId = formData.get("folderId") as string | null;

    if (!file) return NextResponse.json({ success: false, error: "No file provided" }, { status: 400 });
    if (file.size === 0) return NextResponse.json({ success: false, error: "Uploaded file is empty" }, { status: 400 });
    if (file.size > MAX_SIZE) {
      return NextResponse.json(
        { success: false, error: `File exceeds maximum size of ${MAX_SIZE / 1e6} MB` },
        { status: 413 },
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);
    const mimeType = normalizeMimeType(file.name, file.type);

    // Run pre-storage threat/signature scan cleanly
    const scan = scanUploadedBuffer(buffer, file.name, mimeType);
    if (scan.status === "INFECTED") {
      return NextResponse.json(
        { success: false, error: `Security scan blocked upload: ${scan.findings.join("; ")}` },
        { status: 400 },
      );
    }

    const checksum = crypto.createHash("sha256").update(buffer).digest("hex");
    const ext = path.extname(file.name);
    const storedName = `${checksum}${ext}`;
    const orgDir = path.join(UPLOAD_DIR, user.orgId);

    await mkdir(orgDir, { recursive: true });
    await writeFile(path.join(orgDir, storedName), buffer);

    const storageUrl = `/uploads/${user.orgId}/${storedName}`;
    const category = getMimeCategory(mimeType);

    let folderPath = "/";
    if (folderId) {
      const folder = await prisma.storageFolder.findFirst({
        where: { id: folderId, organizationId: user.orgId },
      });
      if (folder) folderPath = folder.path;
    }

    const record = await prisma.storageFile.create({
      data: {
        name: file.name,
        originalName: file.name,
        mimeType,
        category,
        sizeBytes: BigInt(file.size),
        storageUrl,
        checksum,
        folderId: folderId ?? null,
        folderPath,
        virusScanStatus: "PENDING",
        tags: [],
        aiKeywords: [],
        organizationId: user.orgId,
        uploadedById: user.sub,
      },
    });

    const isKnowledgeDoc =
      ["document", "spreadsheet", "presentation"].includes(category) ||
      mimeType === "application/json" ||
      [".pdf", ".docx", ".txt", ".md", ".markdown", ".csv", ".json"].includes(ext.toLowerCase());

    const jobs: Array<{
      fileId: string;
      jobType: "VIRUS_SCAN" | "EXTRACT" | "SUMMARIZE" | "EMBED" | "THUMBNAIL" | "TRANSCRIBE" | "OCR";
    }> = [{ fileId: record.id, jobType: "VIRUS_SCAN" }];

    if (isKnowledgeDoc) {
      jobs.push(
        { fileId: record.id, jobType: "EXTRACT" },
        { fileId: record.id, jobType: "EMBED" },
        { fileId: record.id, jobType: "SUMMARIZE" },
      );
    } else if (category === "image") {
      jobs.push(
        { fileId: record.id, jobType: "OCR" },
        { fileId: record.id, jobType: "EMBED" },
        { fileId: record.id, jobType: "THUMBNAIL" },
      );
    } else if (category === "video") {
      jobs.push(
        { fileId: record.id, jobType: "THUMBNAIL" },
        { fileId: record.id, jobType: "TRANSCRIBE" },
      );
    } else if (category === "audio") {
      jobs.push({ fileId: record.id, jobType: "TRANSCRIBE" });
    }

    await prisma.aiProcessingJob.createMany({
      data: jobs.map((j) => ({
        ...j,
        idempotencyKey: `${j.fileId}:${j.jobType}`,
      })),
    });

    let knowledgeDoc = null;
    if (isKnowledgeDoc || category === "image") {
      knowledgeDoc = await prisma.knowledgeDocument.create({
        data: {
          title: file.name,
          sourceUrl: storageUrl,
          mimeType,
          status: "PENDING",
          sizeBytes: file.size,
          checksum,
          storageFileId: record.id,
          organizationId: user.orgId,
          metadata: { category, folderPath },
        },
      });
    }

    // Automatically trigger background extraction, embedding & Qdrant indexing (no manual script needed)
    scheduleBackgroundJobRunner();

    return NextResponse.json(
      {
        success: true,
        data: {
          ...record,
          sizeBytes: Number(record.sizeBytes),
          category,
          knowledgeDocumentId: knowledgeDoc?.id ?? null,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    console.error("[storage/upload POST]", err);
    return NextResponse.json({ success: false, error: "Upload failed" }, { status: 500 });
  }
}
