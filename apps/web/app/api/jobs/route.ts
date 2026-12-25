export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { processPendingAiJobs } from "@/lib/ai-job-worker";
import {
  claimAndRunBackgroundJobs,
  enqueueBackgroundJob,
  getJobQueueSnapshot,
  retryBackgroundJob,
  schedulePlatformWorkers,
} from "@/lib/background-worker";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const snapshot = await getJobQueueSnapshot(auth.user.orgId);
    return NextResponse.json({ success: true, data: snapshot });
  } catch (err) {
    console.error("[jobs GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const body = (await req.json().catch(() => ({}))) as {
      action?: "enqueue" | "process" | "retry" | "schedule";
      kind?: "background" | "document";
      jobId?: string;
      jobType?: string;
      payload?: Record<string, unknown>;
      idempotencyKey?: string;
      maxAttempts?: number;
      includeRetryWait?: boolean;
    };

    if (body.action === "schedule") {
      schedulePlatformWorkers();
      return NextResponse.json({ success: true, scheduled: true });
    }

    if (body.action === "enqueue") {
      const allowedTypes = [
        "document_pipeline_drain",
        "workflow_execute",
        "workflow_schedule_sweep",
        "memory_expire_sweep",
      ];
      if (!body.jobType || !allowedTypes.includes(body.jobType)) {
        return NextResponse.json(
          { success: false, error: `Unsupported jobType. Allowed: ${allowedTypes.join(", ")}` },
          { status: 400 },
        );
      }
      const queued = await enqueueBackgroundJob({
        organizationId: auth.user.orgId,
        userId: auth.user.sub,
        jobType: body.jobType,
        payload: body.payload,
        idempotencyKey: body.idempotencyKey,
        maxAttempts: body.maxAttempts,
      });
      return NextResponse.json(
        {
          success: true,
          deduplicated: queued.deduplicated,
          data: queued.job,
        },
        { status: queued.deduplicated ? 200 : 201 },
      );
    }

    if (body.action === "retry" && body.jobId) {
      if (body.kind === "document") {
        const aiJob = await prisma.aiProcessingJob.findFirst({
          where: { id: body.jobId, file: { organizationId: auth.user.orgId } },
        });
        if (!aiJob) {
          return NextResponse.json({ success: false, error: "Document job not found." }, { status: 404 });
        }
        await prisma.aiProcessingJob.update({
          where: { id: aiJob.id },
          data: { status: "PENDING", attempts: 0, nextRetryAt: null, errorMessage: null, progress: 0 },
        });
        const docSummary = await processPendingAiJobs(10, true);
        return NextResponse.json({ success: true, data: docSummary });
      }

      const retried = await retryBackgroundJob(body.jobId, auth.user.orgId);
      if (!retried) {
        return NextResponse.json({ success: false, error: "Background job not found." }, { status: 404 });
      }
      return NextResponse.json({ success: true, data: retried });
    }

    const [bgSummary, aiSummary] = await Promise.all([
      claimAndRunBackgroundJobs(20, body.includeRetryWait !== false, auth.user.orgId),
      processPendingAiJobs(20, body.includeRetryWait !== false),
    ]);

    return NextResponse.json({
      success: true,
      data: { background: bgSummary, document: aiSummary },
    });
  } catch (err) {
    console.error("[jobs POST]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
