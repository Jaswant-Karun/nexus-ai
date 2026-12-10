export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { processPendingAiJobs, scheduleBackgroundJobRunner } from "@/lib/ai-job-worker";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const status = req.nextUrl.searchParams.get("status")?.trim();
  const fileId = req.nextUrl.searchParams.get("fileId")?.trim();

  const jobs = await prisma.aiProcessingJob.findMany({
    where: {
      file: { organizationId: auth.user.orgId },
      ...(status ? { status: status as "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED" } : {}),
      ...(fileId ? { fileId } : {}),
    },
    include: {
      file: { select: { id: true, name: true, mimeType: true, storageUrl: true, virusScanStatus: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 60,
  });

  return NextResponse.json({
    success: true,
    data: jobs.map((j) => ({
      id: j.id,
      fileId: j.fileId,
      fileName: j.file.name,
      mimeType: j.file.mimeType,
      virusScanStatus: j.file.virusScanStatus,
      jobType: j.jobType,
      status: j.status,
      progress: j.progress,
      attempts: j.attempts,
      maxAttempts: j.maxAttempts,
      errorMessage: j.errorMessage,
      nextRetryAt: j.nextRetryAt?.toISOString() ?? null,
      startedAt: j.startedAt?.toISOString() ?? null,
      completedAt: j.completedAt?.toISOString() ?? null,
      createdAt: j.createdAt.toISOString(),
    })),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const body = (await req.json().catch(() => ({}))) as {
    action?: "process" | "retry" | "schedule";
    jobId?: string;
    includeRetryWait?: boolean;
  };

  if (body.action === "retry" && body.jobId) {
    const job = await prisma.aiProcessingJob.findFirst({
      where: { id: body.jobId, file: { organizationId: auth.user.orgId } },
    });
    if (!job) {
      return NextResponse.json({ success: false, error: "Job not found." }, { status: 404 });
    }
    await prisma.aiProcessingJob.update({
      where: { id: job.id },
      data: { status: "PENDING", attempts: 0, nextRetryAt: null, errorMessage: null, progress: 0 },
    });
  }

  if (body.action === "schedule") {
    scheduleBackgroundJobRunner();
    return NextResponse.json({ success: true, scheduled: true });
  }

  const summary = await processPendingAiJobs(25, body.includeRetryWait !== false);
  return NextResponse.json({ success: true, data: summary });
}
