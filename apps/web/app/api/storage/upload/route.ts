export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { checkRateLimit, getClientContext } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/audit";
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
const BLOCKED_UPLOAD_EXTENSIONS = new Set([
  ".exe", ".dll", ".bat", ".cmd", ".ps1", ".sh", ".msi", ".com", ".scr",
  ".html", ".htm", ".svg", ".js", ".mjs", ".vbs", ".jar",
]);

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
  if (!auth.ok) return auth.response;
  const user = auth.user;

  const rate = checkRateLimit(`storage-upload:${user.sub}`, 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { success: false, error: `Upload rate limit exceeded. Retry in ${rate.retryAfterSeconds}s.` },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } },
    );
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const folderId = formData.get("folderId") as string | null;

    if (!file) return NextResponse.json({ success: false, error: "No file provided" }, { status: 400 });
    const safeName = path.basename(file.name || "").trim();
    if (!safeName || safeName === "." || safeName === "..") {
      return NextResponse.json({ success: false, error: "Invalid filename" }, { status: 400 });
    }
    const ext = path.extname(safeName).toLowerCase();
    if (BLOCKED_UPLOAD_EXTENSIONS.has(ext)) {
      return NextResponse.json(
        { success: false, error: `File extension '${ext}' is blocked by security policy.` },
        { status: 400 },
      );
    }
    if (file.size === 0) return NextResponse.json({ success: false, error: "Uploaded file is empty" }, { status: 400 });
    if (file.size > MAX_SIZE) {
      return NextResponse.json(
        { success: false, error: `File exceeds maximum size of ${MAX_SIZE / 1e6} MB` },
        { status: 413 },
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);
    const mimeType = normalizeMimeType(safeName, file.type);

    // Run pre-storage threat/signature scan cleanly
    const scan = scanUploadedBuffer(buffer, safeName, mimeType);
    if (scan.status === "INFECTED") {
      const { ipAddress, userAgent } = getClientContext(req);
      await logSecurityEvent({
        userId: user.sub,
        organizationId: user.orgId,
        email: user.email,
        event: "UPLOAD_BLOCKED_INFECTED",
        ipAddress,
        userAgent,
        metadata: { filename: safeName, findings: scan.findings },
      });
      return NextResponse.json(
        { success: false, error: `Security scan blocked upload: ${scan.findings.join("; ")}` },
        { status: 400 },
      );
    }

    const checksum = crypto.createHash("sha256").update(buffer).digest("hex");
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
        name: safeName,
        originalName: safeName,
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
