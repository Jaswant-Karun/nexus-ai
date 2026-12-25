import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { NextRequest } from "next/server";

function loadEnvFallback() {
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(process.cwd(), "apps/web/.env"),
    path.resolve(process.cwd(), "../../.env"),
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const raw = fs.readFileSync(file, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (!process.env[key]) process.env[key] = val;
    }
  }
  if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/nexus_ai";
  }
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = "nexus-test-jwt-secret-key-min-32-chars!!";
  }
  process.env.DISABLE_BG_JOB_WORKER = "1";
}

loadEnvFallback();

async function startLocalSmtpCatcher(): Promise<{
  port: number;
  received: string[];
  close: () => Promise<void>;
}> {
  const received: string[] = [];
  const server = net.createServer((socket) => {
    socket.on("error", () => {
      // Ignore client ECONNRESET after QUIT teardown on Windows
    });
    let dataMode = false;
    let bodyBuf = "";
    socket.write("220 localhost ESMTP NexusCatcher\r\n");
    socket.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      if (dataMode) {
        bodyBuf += text;
        if (bodyBuf.includes("\r\n.\r\n")) {
          dataMode = false;
          received.push(bodyBuf);
          bodyBuf = "";
          socket.write("250 2.0.0 Ok: queued\r\n");
        }
        return;
      }
      const lines = text.split(/\r?\n/).filter(Boolean);
      for (const line of lines) {
        const upper = line.toUpperCase();
        if (upper.startsWith("EHLO") || upper.startsWith("HELO")) {
          socket.write("250-localhost\r\n250 OK\r\n");
        } else if (upper.startsWith("MAIL FROM") || upper.startsWith("RCPT TO")) {
          socket.write("250 OK\r\n");
        } else if (upper === "DATA") {
          dataMode = true;
          socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
        } else if (upper === "QUIT") {
          socket.write("221 Bye\r\n");
          socket.end();
        }
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address() as net.AddressInfo;
  return {
    port: addr.port,
    received,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function startPushWebhookCatcher(): Promise<{
  url: string;
  received: Array<Record<string, unknown>>;
  close: () => Promise<void>;
}> {
  const received: Array<Record<string, unknown>> = [];
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c.toString("utf8");
    });
    req.on("end", () => {
      try {
        received.push(JSON.parse(raw) as Record<string, unknown>);
      } catch {
        // ignore
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address() as net.AddressInfo;
  return {
    url: `http://127.0.0.1:${addr.port}/push`,
    received,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe("NEXUS AI Notifications & Background Processing Infrastructure", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  let orgId = "";
  let userAId = "";
  let userBId = "";
  let tokenA = "";
  let tokenB = "";
  const createdStorageIds: string[] = [];

  before(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { signToken } = await import("../../apps/web/lib/auth");

    const org = await prisma.organization.create({
      data: { name: `Notif Org ${suffix}`, slug: `notif-org-${suffix}` },
    });
    orgId = org.id;

    const uA = await prisma.user.create({
      data: {
        email: `notif-a-${suffix}@nexus.test`,
        name: "Notif Tester A",
        role: "ADMIN",
        emailVerifiedAt: new Date(),
        organizationId: orgId,
      },
    });
    const uB = await prisma.user.create({
      data: {
        email: `notif-b-${suffix}@nexus.test`,
        name: "Notif Tester B",
        role: "MEMBER",
        organizationId: orgId,
      },
    });
    userAId = uA.id;
    userBId = uB.id;
    tokenA = await signToken({ sub: uA.id, email: uA.email, name: uA.name, role: "ADMIN", orgId });
    tokenB = await signToken({ sub: uB.id, email: uB.email, name: uB.name, role: "MEMBER", orgId });
  });

  after(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    await prisma.notification.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
    await prisma.notificationPreference.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
    await prisma.pushDeviceToken.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
    await prisma.backgroundJob.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
    await prisma.workflowSchedule.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
    await prisma.workflowExecution.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
    await prisma.workflow.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
    await prisma.conversationMemory.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
    if (createdStorageIds.length > 0) {
      await prisma.aiProcessingJob.deleteMany({ where: { fileId: { in: createdStorageIds } } }).catch(() => undefined);
      await prisma.knowledgeDocument.deleteMany({ where: { storageFileId: { in: createdStorageIds } } }).catch(() => undefined);
      await prisma.storageFile.deleteMany({ where: { id: { in: createdStorageIds } } }).catch(() => undefined);
    }
    await prisma.user.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
    await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
  });

  it("delivers real SMTP email + Push webhook, respects preferences, and enforces idempotency", async () => {
    const smtp = await startLocalSmtpCatcher();
    const push = await startPushWebhookCatcher();
    const prevEnv = {
      SMTP_HOST: process.env.SMTP_HOST,
      SMTP_PORT: process.env.SMTP_PORT,
      MAIL_FROM: process.env.MAIL_FROM,
      RESEND_API_KEY: process.env.RESEND_API_KEY,
      PUSH_WEBHOOK_URL: process.env.PUSH_WEBHOOK_URL,
      FCM_SERVER_KEY: process.env.FCM_SERVER_KEY,
    };

    try {
      process.env.SMTP_HOST = "127.0.0.1";
      process.env.SMTP_PORT = String(smtp.port);
      process.env.MAIL_FROM = "NEXUS AI <alerts@nexus.test>";
      delete process.env.RESEND_API_KEY;
      process.env.PUSH_WEBHOOK_URL = push.url;
      delete process.env.FCM_SERVER_KEY;

      const { POST: pushTokenPost } = await import("../../apps/web/app/api/notifications/push-token/route");
      const { PUT: prefsPut } = await import("../../apps/web/app/api/notifications/preferences/route");
      const { GET: notifsGet, PATCH: notifsPatch } = await import("../../apps/web/app/api/notifications/route");
      const { dispatchNotification } = await import("../../apps/web/lib/notification-service");

      // Register real mobile device push token
      const regRes = await pushTokenPost(
        new NextRequest("http://localhost:3000/api/notifications/push-token", {
          method: "POST",
          headers: { authorization: `Bearer ${tokenA}`, "content-type": "application/json" },
          body: JSON.stringify({
            token: `fcm-device-tok-${suffix}`,
            platform: "android",
            provider: "fcm",
            deviceLabel: "Pixel Test",
          }),
        }),
      );
      assert.equal(regRes.status, 201);

      // Dispatch idempotent notification (1st call delivers in_app + email + push)
      const idemKey = `test-notif-${suffix}`;
      const d1 = await dispatchNotification({
        organizationId: orgId,
        userId: userAId,
        kind: "system",
        title: "Real Delivery Alert",
        body: "Testing actual SMTP + Push delivery and idempotency.",
        deepLink: "nexusai://notifications",
        idempotencyKey: idemKey,
      });
      assert.equal(d1.created, true);
      assert.equal(d1.deduplicated, false);
      assert.equal(smtp.received.length, 1);
      assert.equal(push.received.length, 1);
      const meta = d1.notification?.deliveryMeta as Record<string, { status: string }>;
      assert.equal(meta.in_app.status, "sent");
      assert.equal(meta.email.status, "sent");
      assert.equal(meta.push.status, "sent");
      assert.equal(meta.sms.status, "skipped"); // SMS disabled & not configured

      // Duplicate dispatch with same idempotencyKey MUST deduplicate cleanly
      const d2 = await dispatchNotification({
        organizationId: orgId,
        userId: userAId,
        kind: "system",
        title: "Real Delivery Alert",
        body: "Should not duplicate.",
        idempotencyKey: idemKey,
      });
      assert.equal(d2.created, false);
      assert.equal(d2.deduplicated, true);
      assert.equal(smtp.received.length, 1);
      assert.equal(push.received.length, 1);

      // Verify per-user isolation: userB does not see userA's notification
      const listB = await notifsGet(
        new NextRequest("http://localhost:3000/api/notifications", {
          headers: { authorization: `Bearer ${tokenB}` },
        }),
      );
      const jsonB = (await listB.json()) as { data: unknown[] };
      assert.equal(jsonB.data.length, 0);

      // Disable workflowCompleted for userA & confirm suppression
      const prefRes = await prefsPut(
        new NextRequest("http://localhost:3000/api/notifications/preferences", {
          method: "PUT",
          headers: { authorization: `Bearer ${tokenA}`, "content-type": "application/json" },
          body: JSON.stringify({ workflowCompleted: false }),
        }),
      );
      assert.equal(prefRes.status, 200);

      const suppressed = await dispatchNotification({
        organizationId: orgId,
        userId: userAId,
        kind: "workflow_completed",
        title: "Suppressed WF",
        body: "Should be skipped.",
        idempotencyKey: `wf-suppressed-${suffix}`,
      });
      assert.equal(suppressed.suppressed, true);
      assert.equal(smtp.received.length, 1);

      // Re-enable workflowCompleted for subsequent tests
      await prefsPut(
        new NextRequest("http://localhost:3000/api/notifications/preferences", {
          method: "PUT",
          headers: { authorization: `Bearer ${tokenA}`, "content-type": "application/json" },
          body: JSON.stringify({ workflowCompleted: true }),
        }),
      );

      // Mark read persists across reads
      const readRes = await notifsPatch(
        new NextRequest("http://localhost:3000/api/notifications", {
          method: "PATCH",
          headers: { authorization: `Bearer ${tokenA}`, "content-type": "application/json" },
          body: JSON.stringify({ action: "read", id: d1.notification!.id }),
        }),
      );
      assert.equal(readRes.status, 200);
      const listA = await notifsGet(
        new NextRequest("http://localhost:3000/api/notifications?filter=unread", {
          headers: { authorization: `Bearer ${tokenA}` },
        }),
      );
      const jsonA = (await listA.json()) as { unreadCount: number; data: unknown[] };
      assert.equal(jsonA.unreadCount, 0);
      assert.equal(jsonA.data.length, 0);
    } finally {
      await smtp.close();
      await push.close();
      if (prevEnv.SMTP_HOST !== undefined) process.env.SMTP_HOST = prevEnv.SMTP_HOST;
      else delete process.env.SMTP_HOST;
      if (prevEnv.SMTP_PORT !== undefined) process.env.SMTP_PORT = prevEnv.SMTP_PORT;
      else delete process.env.SMTP_PORT;
      if (prevEnv.MAIL_FROM !== undefined) process.env.MAIL_FROM = prevEnv.MAIL_FROM;
      else delete process.env.MAIL_FROM;
      if (prevEnv.RESEND_API_KEY !== undefined) process.env.RESEND_API_KEY = prevEnv.RESEND_API_KEY;
      if (prevEnv.PUSH_WEBHOOK_URL !== undefined) process.env.PUSH_WEBHOOK_URL = prevEnv.PUSH_WEBHOOK_URL;
      else delete process.env.PUSH_WEBHOOK_URL;
      if (prevEnv.FCM_SERVER_KEY !== undefined) process.env.FCM_SERVER_KEY = prevEnv.FCM_SERVER_KEY;
    }
  });

  it("emits real workflow completion & failure notifications automatically on DAG runs", async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { startWorkflowExecution } = await import("../../apps/web/lib/workflow-engine");

    // 1. Completing DAG workflow (input -> output)
    const wfOk = await prisma.workflow.create({
      data: {
        name: `Notif Pass WF ${suffix}`,
        description: "Test completion notification",
        status: "ACTIVE",
        organizationId: orgId,
        createdById: userAId,
        nodes: [
          { id: "n1", kind: "input", label: "Start", config: {} },
          { id: "n2", kind: "output", label: "End", config: {} },
        ],
        edges: [{ id: "e1", source: "n1", target: "n2" }],
      },
    });
    const execOk = await startWorkflowExecution({
      workflowId: wfOk.id,
      organizationId: orgId,
      userId: userAId,
      input: { query: "ok" },
      wait: true,
    });
    assert.equal(execOk?.status, "COMPLETED");

    // 2. Failing DAG workflow (broken external HTTP request node)
    const wfFail = await prisma.workflow.create({
      data: {
        name: `Notif Fail WF ${suffix}`,
        description: "Test failure notification",
        status: "ACTIVE",
        organizationId: orgId,
        createdById: userAId,
        nodes: [
          {
            id: "n1",
            kind: "validation",
            label: "Strict Check",
            config: {
              requiredFields: ["mustExistKey"],
              failOnInvalid: true,
              onError: "fail",
              maxRetries: 0,
            },
          },
        ],
        edges: [],
      },
    });
    const execFail = await startWorkflowExecution({
      workflowId: wfFail.id,
      organizationId: orgId,
      userId: userAId,
      input: {},
      wait: true,
    });
    assert.equal(execFail?.status, "FAILED");

    const wfNotifs = await prisma.notification.findMany({
      where: {
        userId: userAId,
        entityId: { in: [execOk!.id, execFail!.id] },
      },
    });
    assert.equal(wfNotifs.length, 2);
    const okNotif = wfNotifs.find((n) => n.kind === "workflow_completed");
    const failNotif = wfNotifs.find((n) => n.kind === "workflow_failed");
    assert.ok(okNotif);
    assert.equal(okNotif.deepLink, `nexusai://workflows/${execOk!.id}`);
    assert.ok(failNotif);
    assert.equal(failNotif.deepLink, `nexusai://workflows/${execFail!.id}`);
  });

  it("handles background job retries, permanent FAILED states, idempotency & document failure alerts", async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const {
      claimAndRunBackgroundJobs,
      enqueueBackgroundJob,
      registerBackgroundJobHandler,
    } = await import("../../apps/web/lib/background-worker");
    const { processPendingAiJobs } = await import("../../apps/web/lib/ai-job-worker");
    const { GET: jobsGet, POST: jobsPost } = await import("../../apps/web/app/api/jobs/route");

    let calls = 0;
    const jobTypeFlaky = `test_flaky_${suffix}`;
    const jobTypeDead = `test_dead_${suffix}`;

    registerBackgroundJobHandler(jobTypeFlaky, async () => {
      calls++;
      if (calls === 1) throw new Error("Transient upstream failure");
      return { recoveredOnCall: calls };
    });

    registerBackgroundJobHandler(jobTypeDead, async () => {
      throw new Error("Fatal permanent job failure");
    });

    // Idempotent enqueue deduplication
    const q1 = await enqueueBackgroundJob({
      organizationId: orgId,
      userId: userAId,
      jobType: jobTypeFlaky,
      idempotencyKey: `bg-idem-${suffix}`,
      maxAttempts: 2,
    });
    const q2 = await enqueueBackgroundJob({
      organizationId: orgId,
      userId: userAId,
      jobType: jobTypeFlaky,
      idempotencyKey: `bg-idem-${suffix}`,
      maxAttempts: 2,
    });
    assert.equal(q1.deduplicated, false);
    assert.equal(q2.deduplicated, true);
    assert.equal(q1.job.id, q2.job.id);

    // First run fails once -> rescheduled to PENDING with nextRetryAt (not marked COMPLETED)
    const run1 = await claimAndRunBackgroundJobs(10, true, orgId);
    assert.equal(run1.retried, 1);
    const afterRetryWait = await prisma.backgroundJob.findUnique({ where: { id: q1.job.id } });
    assert.equal(afterRetryWait?.status, "PENDING");
    assert.ok(afterRetryWait?.errorMessage?.includes("Transient upstream failure"));

    // Second run succeeds cleanly
    const run2 = await claimAndRunBackgroundJobs(10, true, orgId);
    assert.equal(run2.completed, 1);
    const afterSuccess = await prisma.backgroundJob.findUnique({ where: { id: q1.job.id } });
    assert.equal(afterSuccess?.status, "COMPLETED");

    // Exhausting retries marks job strictly FAILED (never COMPLETED)
    const dead = await enqueueBackgroundJob({
      organizationId: orgId,
      userId: userAId,
      jobType: jobTypeDead,
      maxAttempts: 2,
      idempotencyKey: `bg-dead-${suffix}`,
    });
    await claimAndRunBackgroundJobs(10, true, orgId); // attempt 1 -> retry
    await claimAndRunBackgroundJobs(10, true, orgId); // attempt 2 -> FAILED
    const deadRow = await prisma.backgroundJob.findUnique({ where: { id: dead.job.id } });
    assert.equal(deadRow?.status, "FAILED");
    assert.ok(deadRow?.errorMessage?.includes("Fatal permanent job failure"));

    // Document AI job failure with missing disk file notifies user + never lies as COMPLETED
    const missingFile = await prisma.storageFile.create({
      data: {
        name: "missing-doc.txt",
        originalName: "missing-doc.txt",
        mimeType: "text/plain",
        category: "document",
        sizeBytes: BigInt(128),
        storageUrl: `/uploads/${orgId}/nonexistent-${suffix}.txt`,
        checksum: "missing123",
        organizationId: orgId,
        uploadedById: userAId,
      },
    });
    createdStorageIds.push(missingFile.id);

    await prisma.aiProcessingJob.create({
      data: {
        fileId: missingFile.id,
        jobType: "VIRUS_SCAN",
        status: "PENDING",
        maxAttempts: 1,
        idempotencyKey: `${missingFile.id}:VIRUS_SCAN`,
      },
    });

    const docRun = await processPendingAiJobs(10, true, orgId);
    assert.equal(docRun.failed, 1);
    const docFailNotif = await prisma.notification.findFirst({
      where: { userId: userAId, kind: "document_failed", entityId: missingFile.id },
    });
    assert.ok(docFailNotif);

    // Scheduled memory expiration sweep executes cleanly via BackgroundJob queue
    await prisma.conversationMemory.create({
      data: {
        userId: userAId,
        organizationId: orgId,
        scope: "working",
        content: "Ephemeral memory ready to expire",
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    const memEnq = await jobsPost(
      new NextRequest("http://localhost:3000/api/jobs", {
        method: "POST",
        headers: { authorization: `Bearer ${tokenA}`, "content-type": "application/json" },
        body: JSON.stringify({
          action: "enqueue",
          jobType: "memory_expire_sweep",
          idempotencyKey: `mem-sweep-${suffix}`,
        }),
      }),
    );
    assert.equal(memEnq.status, 201);
    const processRes = await jobsPost(
      new NextRequest("http://localhost:3000/api/jobs", {
        method: "POST",
        headers: { authorization: `Bearer ${tokenA}`, "content-type": "application/json" },
        body: JSON.stringify({ action: "process" }),
      }),
    );
    assert.equal(processRes.status, 200);

    // Monitoring GET /api/jobs reports real queue counts
    const snapRes = await jobsGet(
      new NextRequest("http://localhost:3000/api/jobs", {
        headers: { authorization: `Bearer ${tokenA}` },
      }),
    );
    assert.equal(snapRes.status, 200);
    const snapJson = (await snapRes.json()) as {
      data: { counts: { completed: number; failed: number }; backgroundJobs: unknown[]; aiJobs: unknown[] };
    };
    assert.ok(snapJson.data.counts.completed >= 2);
    assert.ok(snapJson.data.counts.failed >= 2);
  });
});
