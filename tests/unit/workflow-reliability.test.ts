import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

function loadEnvFallback() {
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), ".env.local"),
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
}

loadEnvFallback();
process.env.DISABLE_BG_JOB_WORKER = "1";

describe("NEXUS AI Workflow Engine Reliability, Recovery & Idempotency", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  let orgId = "";
  let userId = "";
  let token = "";
  let workflowId = "";

  before(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { signToken } = await import("../../apps/web/lib/auth");

    const org = await prisma.organization.create({
      data: { name: `WF Rel Org ${suffix}`, slug: `wf-rel-org-${suffix}` },
    });
    orgId = org.id;

    const user = await prisma.user.create({
      data: {
        email: `wf-rel-${suffix}@nexus.test`,
        name: "WF Reliability Tester",
        role: "ADMIN",
        organizationId: org.id,
      },
    });
    userId = user.id;

    token = await signToken({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      orgId: org.id,
    });

    const wf = await prisma.workflow.create({
      data: {
        name: `Reliability Workflow ${suffix}`,
        description: "Tests idempotency, pause/resume, recovery, and cleanup",
        organizationId: org.id,
        createdById: user.id,
        nodes: [
          { id: "n1", kind: "trigger", label: "Start", config: {} },
          { id: "n2", kind: "transform", label: "Step 2", config: { template: "ok" } },
        ],
        edges: [{ id: "e1", source: "n1", target: "n2" }],
      },
    });
    workflowId = wf.id;
  });

  after(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    if (orgId) {
      await prisma.notification.deleteMany({ where: { organizationId: orgId } });
      await prisma.workflowExecutionLog.deleteMany({ where: { execution: { organizationId: orgId } } });
      await prisma.workflowNodeExecution.deleteMany({ where: { execution: { organizationId: orgId } } });
      await prisma.workflowExecution.deleteMany({ where: { organizationId: orgId } });
      await prisma.workflow.deleteMany({ where: { organizationId: orgId } });
      await prisma.securityAuditLog.deleteMany({ where: { organizationId: orgId } });
      await prisma.user.deleteMany({ where: { organizationId: orgId } });
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  });

  it("enforces idempotency on duplicate execution requests", async () => {
    const { POST: executePost } = await import("../../apps/web/app/api/workflows/[id]/execute/route");
    const idemKey = `idem-${suffix}-001`;

    const req1 = new NextRequest(`http://localhost:3000/api/workflows/${workflowId}/execute`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idemKey,
      },
      body: JSON.stringify({ input: { source: "test" }, wait: true }),
    });
    const res1 = await executePost(req1, { params: Promise.resolve({ id: workflowId }) });
    assert.equal(res1.status, 200);
    const json1 = (await res1.json()) as { data: { id: string } };

    const req2 = new NextRequest(`http://localhost:3000/api/workflows/${workflowId}/execute`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idemKey,
      },
      body: JSON.stringify({ input: { source: "test" }, wait: true }),
    });
    const res2 = await executePost(req2, { params: Promise.resolve({ id: workflowId }) });
    assert.equal(res2.status, 200);
    const json2 = (await res2.json()) as { data: { id: string } };

    assert.equal(json1.data.id, json2.data.id);
  });

  it("supports manual pause, resume, worker-restart recovery, abandoned cleanup, and queue health", async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const engine = await import("../../apps/web/lib/workflow-engine");
    const { GET: healthGet } = await import("../../apps/web/app/api/workflows/health/route");

    // 1. Simulate interrupted execution (worker crashed mid-run)
    const interrupted = await prisma.workflowExecution.create({
      data: {
        workflowId,
        workflowVersion: 1,
        organizationId: orgId,
        triggeredById: userId,
        triggerType: "manual",
        status: "RUNNING",
        totalNodes: 2,
        startedAt: new Date(Date.now() - 10 * 60_000),
        nodeExecutions: {
          create: [
            { nodeId: "n1", nodeKind: "trigger", label: "Start", wave: 0, status: "COMPLETED" },
            { nodeId: "n2", nodeKind: "transform", label: "Step 2", wave: 1, status: "RUNNING" },
          ],
        },
      },
    });

    const rec = await engine.recoverInterruptedWorkflowExecutions({
      organizationId: orgId,
      staleAfterMs: 60_000,
      resume: true,
      wait: true,
    });
    assert.ok(rec.recoveredIds.includes(interrupted.id));

    const afterRec = await engine.getWorkflowExecutionDetail(interrupted.id, orgId);
    assert.equal(afterRec?.status, "COMPLETED");

    // 2. Pause & Resume
    const pausedExec = await prisma.workflowExecution.create({
      data: {
        workflowId,
        workflowVersion: 1,
        organizationId: orgId,
        triggeredById: userId,
        triggerType: "manual",
        status: "RUNNING",
        totalNodes: 2,
        nodeExecutions: {
          create: [
            { nodeId: "n1", nodeKind: "trigger", label: "Start", wave: 0, status: "COMPLETED" },
            { nodeId: "n2", nodeKind: "transform", label: "Step 2", wave: 1, status: "PENDING" },
          ],
        },
      },
    });

    const paused = await engine.pauseWorkflowExecution(pausedExec.id, orgId);
    assert.equal(paused?.status, "PAUSED_APPROVAL");

    const resumed = await engine.resumeWorkflowExecution(pausedExec.id, orgId, true);
    assert.equal(resumed?.status, "COMPLETED");

    // 3. Abandoned execution cleanup
    const abandonedExec = await prisma.workflowExecution.create({
      data: {
        workflowId,
        workflowVersion: 1,
        organizationId: orgId,
        triggeredById: userId,
        triggerType: "manual",
        status: "RUNNING",
        totalNodes: 1,
        startedAt: new Date(Date.now() - 120 * 60_000),
        nodeExecutions: {
          create: [{ nodeId: "n1", nodeKind: "trigger", label: "Start", wave: 0, status: "RUNNING" }],
        },
      },
    });

    const cleaned = await engine.cleanupAbandonedWorkflowExecutions({
      organizationId: orgId,
      abandonedAfterMs: 60 * 60_000,
    });
    assert.ok(cleaned.cleaned >= 1);
    const afterClean = await engine.getWorkflowExecutionDetail(abandonedExec.id, orgId);
    assert.equal(afterClean?.status, "FAILED");

    // 4. Queue Health Endpoint
    const hRes = await healthGet(
      new NextRequest("http://localhost:3000/api/workflows/health", {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    assert.equal(hRes.status, 200);
    const hJson = (await hRes.json()) as { success: boolean; data: { runningExecutions: number } };
    assert.equal(hJson.success, true);
    assert.equal(typeof hJson.data.runningExecutions, "number");
  });
});
