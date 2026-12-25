import { readFile } from "node:fs/promises";
import { prisma } from "@/lib/prisma";
import { anyProvidersConfigured, chat as nexusComplete } from "@/lib/ai/nexus";
import { notifyDocumentOutcome } from "@/lib/notification-service";
import {
  deterministicVectorId,
  indexChunksInQdrant,
  ingestDocumentToPostgresAndQdrant,
  resolveStorageDiskPath,
  scanUploadedBuffer,
} from "@/lib/document-pipeline";

declare global {
  // eslint-disable-next-line no-var
  var _nexusAiJobTimer: ReturnType<typeof setInterval> | undefined;
  // eslint-disable-next-line no-var
  var _nexusAiJobRunning: boolean | undefined;
}

export interface JobRunSummary {
  processed: number;
  completed: number;
  retried: number;
  failed: number;
}

async function handleJobFailure(params: {
  jobId: string;
  fileId: string;
  jobType: string;
  attempts: number;
  maxAttempts: number;
  message: string;
  markDocFailed?: boolean;
}): Promise<"retried" | "failed"> {
  const canRetry = params.attempts < params.maxAttempts;
  if (canRetry) {
    const backoffMs = Math.min(60_000, 1500 * Math.pow(2, params.attempts - 1));
    await prisma.aiProcessingJob.update({
      where: { id: params.jobId },
      data: {
        status: "PENDING",
        progress: 0,
        nextRetryAt: new Date(Date.now() + backoffMs),
        errorMessage: `Attempt ${params.attempts}/${params.maxAttempts} failed: ${params.message}`,
      },
    });
    return "retried";
  }

  await prisma.aiProcessingJob.update({
    where: { id: params.jobId },
    data: {
      status: "FAILED",
      progress: 0,
      completedAt: new Date(),
      nextRetryAt: null,
      errorMessage: params.message,
    },
  });

  if (params.markDocFailed) {
    await prisma.knowledgeDocument.updateMany({
      where: { storageFileId: params.fileId },
      data: {
        status: "FAILED",
        errorMessage: `${params.jobType} failed after ${params.attempts} attempt(s): ${params.message}`,
        retryCount: params.attempts,
      },
    });
  }

  const file = await prisma.storageFile.findUnique({
    where: { id: params.fileId },
    select: { organizationId: true, uploadedById: true, name: true },
  });
  if (file) {
    await notifyDocumentOutcome({
      fileId: params.fileId,
      organizationId: file.organizationId,
      userId: file.uploadedById,
      title: file.name,
      status: "FAILED",
      error: `${params.jobType} failed after ${params.attempts} attempt(s): ${params.message}`,
    }).catch(() => {});
  }
  return "failed";
}

async function runVirusScanJob(jobId: string, fileId: string): Promise<"completed" | "retried" | "failed"> {
  const claimed = await prisma.aiProcessingJob.updateMany({
    where: { id: jobId, status: "PENDING" },
    data: { status: "PROCESSING", startedAt: new Date(), progress: 20, attempts: { increment: 1 } },
  });
  if (claimed.count === 0) return "completed";

  const job = await prisma.aiProcessingJob.findUnique({
    where: { id: jobId },
    include: { file: true },
  });
  if (!job) return "completed";

  try {
    const diskPath = await resolveStorageDiskPath(job.file.organizationId, job.file.storageUrl);
    const buffer = await readFile(diskPath);
    const scan = scanUploadedBuffer(buffer, job.file.name, job.file.mimeType);

    await prisma.storageFile.update({
      where: { id: fileId },
      data: { virusScanStatus: scan.status },
    });

    if (scan.status === "INFECTED") {
      const reason = `Threat scan blocked file: ${scan.findings.join("; ")}`;
      await prisma.aiProcessingJob.updateMany({
        where: { fileId, status: "PENDING" },
        data: { status: "FAILED", errorMessage: reason, completedAt: new Date() },
      });
      await prisma.aiProcessingJob.update({
        where: { id: jobId },
        data: { status: "FAILED", progress: 100, completedAt: new Date(), errorMessage: reason, result: scan as object },
      });
      await prisma.knowledgeDocument.updateMany({
        where: { storageFileId: fileId },
        data: { status: "FAILED", errorMessage: reason },
      });
      await notifyDocumentOutcome({
        fileId,
        organizationId: job.file.organizationId,
        userId: job.file.uploadedById,
        title: job.file.name,
        status: "FAILED",
        error: reason,
      }).catch(() => {});
      return "failed";
    }

    await prisma.aiProcessingJob.update({
      where: { id: jobId },
      data: { status: "COMPLETED", progress: 100, completedAt: new Date(), errorMessage: null, result: scan as object },
    });
    return "completed";
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return handleJobFailure({
      jobId,
      fileId,
      jobType: job.jobType,
      attempts: job.attempts,
      maxAttempts: job.maxAttempts,
      message,
      markDocFailed: true,
    });
  }
}

async function runExtractOrOcrJob(jobId: string, fileId: string): Promise<"completed" | "retried" | "failed"> {
  // Ensure VIRUS_SCAN finished CLEAN before extracting
  const pendingScan = await prisma.aiProcessingJob.findFirst({
    where: { fileId, jobType: "VIRUS_SCAN", status: { in: ["PENDING", "PROCESSING"] } },
  });
  if (pendingScan) return "completed";

  const claimed = await prisma.aiProcessingJob.updateMany({
    where: { id: jobId, status: "PENDING" },
    data: { status: "PROCESSING", startedAt: new Date(), progress: 15, attempts: { increment: 1 } },
  });
  if (claimed.count === 0) return "completed";

  const job = await prisma.aiProcessingJob.findUnique({
    where: { id: jobId },
    include: { file: true },
  });
  if (!job) return "completed";

  if (job.file.virusScanStatus === "INFECTED") {
    await prisma.aiProcessingJob.update({
      where: { id: jobId },
      data: { status: "FAILED", completedAt: new Date(), errorMessage: "Blocked by malware scan." },
    });
    return "failed";
  }

  try {
    const diskPath = await resolveStorageDiskPath(job.file.organizationId, job.file.storageUrl);
    const buffer = await readFile(diskPath);

    let kDoc = await prisma.knowledgeDocument.findFirst({
      where: { storageFileId: job.file.id, organizationId: job.file.organizationId },
    });
    if (!kDoc) {
      kDoc = await prisma.knowledgeDocument.create({
        data: {
          title: job.file.name,
          sourceUrl: job.file.storageUrl,
          mimeType: job.file.mimeType,
          status: "PENDING",
          sizeBytes: Number(job.file.sizeBytes),
          checksum: job.file.checksum,
          storageFileId: job.file.id,
          organizationId: job.file.organizationId,
        },
      });
    }

    const res = await ingestDocumentToPostgresAndQdrant({
      documentId: kDoc.id,
      organizationId: job.file.organizationId,
      title: job.file.name,
      mimeType: job.file.mimeType,
      buffer,
      sourceUrl: job.file.storageUrl,
      storageFileId: job.file.id,
      checksum: job.file.checksum,
    });

    await prisma.aiProcessingJob.update({
      where: { id: jobId },
      data: {
        status: "COMPLETED",
        progress: 100,
        completedAt: new Date(),
        errorMessage: null,
        result: {
          documentId: kDoc.id,
          chunks: res.chunkCount,
          characters: res.cleanedText.length,
          ocrUsed: res.ocrUsed,
          vectorStatus: res.vectorStatus,
        },
      },
    });
    return "completed";
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return handleJobFailure({
      jobId,
      fileId,
      jobType: job.jobType,
      attempts: job.attempts,
      maxAttempts: job.maxAttempts,
      message,
      markDocFailed: true,
    });
  }
}

async function runEmbedJob(jobId: string, fileId: string): Promise<"completed" | "retried" | "failed"> {
  const pendingExtract = await prisma.aiProcessingJob.findFirst({
    where: { fileId, jobType: { in: ["VIRUS_SCAN", "EXTRACT", "OCR"] }, status: { in: ["PENDING", "PROCESSING"] } },
  });
  if (pendingExtract) return "completed";

  const claimed = await prisma.aiProcessingJob.updateMany({
    where: { id: jobId, status: "PENDING" },
    data: { status: "PROCESSING", startedAt: new Date(), progress: 25, attempts: { increment: 1 } },
  });
  if (claimed.count === 0) return "completed";

  const job = await prisma.aiProcessingJob.findUnique({
    where: { id: jobId },
    include: { file: true },
  });
  if (!job) return "completed";

  try {
    const doc = await prisma.knowledgeDocument.findFirst({
      where: { storageFileId: fileId, organizationId: job.file.organizationId },
      include: { chunks: { orderBy: { chunkIndex: "asc" } } },
    });
    if (!doc || doc.chunks.length === 0) {
      throw new Error("No extracted chunks are available for vector embedding.");
    }

    const qRes = await indexChunksInQdrant({
      organizationId: job.file.organizationId,
      documentId: doc.id,
      storageFileId: fileId,
      title: doc.title,
      sourceUrl: doc.sourceUrl,
      mimeType: doc.mimeType,
      chunks: doc.chunks.map((c) => c.text),
      vectorIds: doc.chunks.map((c, idx) => c.vectorId || deterministicVectorId(doc.id, idx)),
    });

    const prevMeta = (doc.metadata as Record<string, unknown>) ?? {};
    await prisma.knowledgeDocument.update({
      where: { id: doc.id },
      data: {
        status: "INDEXED",
        errorMessage: null,
        metadata: {
          ...prevMeta,
          vectorStore: "qdrant",
          embedModel: qRes.modelUsed,
          embedProvider: qRes.providerUsed,
          dimensions: qRes.dimensions,
        },
      },
    });

    await prisma.aiProcessingJob.update({
      where: { id: jobId },
      data: {
        status: "COMPLETED",
        progress: 100,
        completedAt: new Date(),
        errorMessage: null,
        result: qRes as object,
      },
    });
    await notifyDocumentOutcome({
      fileId,
      documentId: doc.id,
      organizationId: job.file.organizationId,
      userId: job.file.uploadedById,
      title: doc.title,
      status: "INDEXED",
      chunkCount: doc.chunks.length,
    }).catch(() => {});
    return "completed";
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return handleJobFailure({
      jobId,
      fileId,
      jobType: job.jobType,
      attempts: job.attempts,
      maxAttempts: job.maxAttempts,
      message,
      markDocFailed: false,
    });
  }
}

async function runSummarizeJob(jobId: string, fileId: string): Promise<"completed" | "retried" | "failed"> {
  const pendingExtract = await prisma.aiProcessingJob.findFirst({
    where: { fileId, jobType: { in: ["VIRUS_SCAN", "EXTRACT", "OCR"] }, status: { in: ["PENDING", "PROCESSING"] } },
  });
  if (pendingExtract) return "completed";

  const claimed = await prisma.aiProcessingJob.updateMany({
    where: { id: jobId, status: "PENDING" },
    data: { status: "PROCESSING", startedAt: new Date(), progress: 30, attempts: { increment: 1 } },
  });
  if (claimed.count === 0) return "completed";

  const job = await prisma.aiProcessingJob.findUnique({
    where: { id: jobId },
    include: { file: true },
  });
  if (!job) return "completed";

  try {
    const text = job.file.aiExtractedText?.trim();
    if (!text) {
      await prisma.aiProcessingJob.update({
        where: { id: jobId },
        data: { status: "COMPLETED", progress: 100, completedAt: new Date(), result: { skipped: "no extracted text" } },
      });
      return "completed";
    }

    let summary = text.slice(0, 320);
    let modelUsed = "extractive";
    if (anyProvidersConfigured()) {
      const resp = await nexusComplete({
        model: "auto",
        temperature: 0.2,
        maxTokens: 220,
        usageContext: {
          organizationId: job.file.organizationId,
          source: "job",
          metadata: { jobId, fileId, jobType: job.jobType },
        },
        messages: [
          { role: "system", content: "Summarize this document cleanly in 2-3 factual sentences." },
          { role: "user", content: text.slice(0, 6000) },
        ],
      });
      if (resp.content.trim()) {
        summary = resp.content.trim();
        modelUsed = resp.model;
      }
    }

    await prisma.storageFile.update({
      where: { id: fileId },
      data: { aiSummary: summary },
    });
    await prisma.aiProcessingJob.update({
      where: { id: jobId },
      data: { status: "COMPLETED", progress: 100, completedAt: new Date(), errorMessage: null, result: { modelUsed } },
    });
    return "completed";
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return handleJobFailure({
      jobId,
      fileId,
      jobType: job.jobType,
      attempts: job.attempts,
      maxAttempts: job.maxAttempts,
      message,
      markDocFailed: false,
    });
  }
}

export async function processPendingAiJobs(
  limit = 25,
  includeRetryWait = false,
  organizationId?: string,
): Promise<JobRunSummary> {
  const now = new Date();
  const pendingJobs = await prisma.aiProcessingJob.findMany({
    where: {
      status: "PENDING",
      jobType: { in: ["VIRUS_SCAN", "EXTRACT", "OCR", "EMBED", "SUMMARIZE"] },
      ...(organizationId ? { file: { organizationId } } : {}),
      ...(includeRetryWait ? {} : { OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }] }),
    },
    orderBy: [{ createdAt: "asc" }],
    take: limit,
    select: { id: true, fileId: true, jobType: true },
  });

  // Enforce stage priority order: VIRUS_SCAN -> EXTRACT/OCR -> EMBED -> SUMMARIZE
  const priority: Record<string, number> = {
    VIRUS_SCAN: 0,
    EXTRACT: 1,
    OCR: 1,
    EMBED: 2,
    SUMMARIZE: 3,
  };
  pendingJobs.sort((a, b) => (priority[a.jobType] ?? 9) - (priority[b.jobType] ?? 9));

  const summary: JobRunSummary = { processed: 0, completed: 0, retried: 0, failed: 0 };
  for (const j of pendingJobs) {
    summary.processed++;
    let outcome: "completed" | "retried" | "failed" = "completed";
    if (j.jobType === "VIRUS_SCAN") {
      outcome = await runVirusScanJob(j.id, j.fileId);
    } else if (j.jobType === "EXTRACT" || j.jobType === "OCR") {
      outcome = await runExtractOrOcrJob(j.id, j.fileId);
    } else if (j.jobType === "EMBED") {
      outcome = await runEmbedJob(j.id, j.fileId);
    } else if (j.jobType === "SUMMARIZE") {
      outcome = await runSummarizeJob(j.id, j.fileId);
    }
    if (outcome === "completed") summary.completed++;
    else if (outcome === "retried") summary.retried++;
    else summary.failed++;
  }
  return summary;
}

export async function retryDocumentJobs(documentId: string, organizationId: string): Promise<{ queued: number; summary: JobRunSummary }> {
  const doc = await prisma.knowledgeDocument.findFirst({
    where: { id: documentId, organizationId },
    select: { id: true, storageFileId: true },
  });
  if (!doc) {
    throw new Error("Document not found.");
  }
  if (!doc.storageFileId) {
    throw new Error("Document has no backing storage file to re-process.");
  }

  const updated = await prisma.aiProcessingJob.updateMany({
    where: { fileId: doc.storageFileId, status: { in: ["FAILED", "PENDING"] } },
    data: { status: "PENDING", attempts: 0, nextRetryAt: null, errorMessage: null, progress: 0 },
  });
  await prisma.knowledgeDocument.update({
    where: { id: doc.id },
    data: { status: "PENDING", errorMessage: null },
  });

  // Drain dependency chain immediately (VIRUS_SCAN -> EXTRACT/OCR -> EMBED -> SUMMARIZE)
  let totalProcessed = 0;
  let totalCompleted = 0;
  let totalRetried = 0;
  let totalFailed = 0;
  for (let pass = 0; pass < 3; pass++) {
    const s = await processPendingAiJobs(10, true, organizationId);
    totalProcessed += s.processed;
    totalCompleted += s.completed;
    totalRetried += s.retried;
    totalFailed += s.failed;
    if (s.processed === 0) break;
  }

  return {
    queued: updated.count,
    summary: { processed: totalProcessed, completed: totalCompleted, retried: totalRetried, failed: totalFailed },
  };
}

export function scheduleBackgroundJobRunner(): void {
  if (process.env.DISABLE_BG_JOB_WORKER === "1") return;

  const triggerDrain = async () => {
    if (globalThis._nexusAiJobRunning) return;
    globalThis._nexusAiJobRunning = true;
    try {
      for (let i = 0; i < 4; i++) {
        const res = await processPendingAiJobs(10);
        if (res.processed === 0) break;
      }
    } catch (err) {
      console.error("[ai-job-worker] Background drain failed:", err);
    } finally {
      globalThis._nexusAiJobRunning = false;
    }
  };

  setImmediate(() => {
    void triggerDrain();
  });

  if (!globalThis._nexusAiJobTimer) {
    const timer = setInterval(() => {
      void triggerDrain();
    }, 15_000);
    if (typeof timer.unref === "function") timer.unref();
    globalThis._nexusAiJobTimer = timer;
  }
}
