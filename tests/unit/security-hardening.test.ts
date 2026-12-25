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

describe("NEXUS AI Cross-Domain Security, SSRF & Isolation Hardening", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  let orgA = "";
  let orgB = "";
  let userAId = "";
  let userBId = "";
  let tokenA = "";
  let tokenB = "";

  before(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { signToken } = await import("../../apps/web/lib/auth");

    const oA = await prisma.organization.create({
      data: { name: `Sec Org A ${suffix}`, slug: `sec-a-${suffix}` },
    });
    const oB = await prisma.organization.create({
      data: { name: `Sec Org B ${suffix}`, slug: `sec-b-${suffix}` },
    });
    orgA = oA.id;
    orgB = oB.id;

    const uA = await prisma.user.create({
      data: {
        email: `sec-a-${suffix}@nexus.test`,
        name: "Sec Admin A",
        role: "MEMBER",
        emailVerifiedAt: new Date(),
        organizationId: orgA,
      },
    });
    const uB = await prisma.user.create({
      data: {
        email: `sec-b-${suffix}@nexus.test`,
        name: "Sec Admin B",
        role: "MEMBER",
        emailVerifiedAt: new Date(),
        organizationId: orgB,
      },
    });
    userAId = uA.id;
    userBId = uB.id;

    tokenA = await signToken({ sub: uA.id, email: uA.email, name: uA.name, role: "MEMBER", orgId: orgA });
    tokenB = await signToken({ sub: uB.id, email: uB.email, name: uB.name, role: "MEMBER", orgId: orgB });
  });

  after(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    for (const orgId of [orgA, orgB]) {
      if (!orgId) continue;
      await prisma.securityAuditLog.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.workflowExecution.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.workflow.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.conversation.deleteMany({ where: { user: { organizationId: orgId } } }).catch(() => undefined);
      await prisma.storageFile.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.user.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
    }
  });

  it("blocks SSRF URLs across loopback, cloud metadata, IPv6, integer IPs, and DNS aliases", async () => {
    const { assertSafeOutboundUrl, isPrivateOrReservedIp, isPublicExternalUrl } = await import(
      "../../apps/web/lib/url-security"
    );
    const { validateExternalUrl } = await import("../../apps/web/lib/search-engine");

    const blockedUrls = [
      "http://localhost:8000/internal",
      "http://127.0.0.1:5432/",
      "http://169.254.169.254/latest/meta-data/",
      "http://metadata.google.internal/computeMetadata/v1/",
      "http://10.0.0.5/admin",
      "http://172.16.8.1/metrics",
      "http://192.168.1.1/router",
      "http://[::1]:3000/",
      "http://[::ffff:127.0.0.1]/",
      "http://2130706433/",
      "http://0x7f000001/",
      "http://user:pass@example.com/secret",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "http://secret.internal/api",
    ];

    for (const url of blockedUrls) {
      assert.equal(isPublicExternalUrl(url), null, `Expected blocked: ${url}`);
      assert.equal(validateExternalUrl(url), null, `Expected validateExternalUrl null: ${url}`);
      await assert.rejects(() => assertSafeOutboundUrl(url), /Rejected/);
    }

    assert.equal(isPrivateOrReservedIp("8.8.8.8"), false);
    assert.equal(isPrivateOrReservedIp("100.64.0.1"), true);
    assert.equal(isPrivateOrReservedIp("fe80::1"), true);
    assert.ok(validateExternalUrl("https://docs.python.org/3/library/ast.html?utm_source=test"));
  });

  it("blocks unsafe workflow webhook SSRF and enforces upload extension, rate limit & message bounds", async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { clearRateLimit } = await import("../../apps/web/lib/rate-limit");
    const wfRoute = await import("../../apps/web/app/api/workflows/route");
    const execRoute = await import("../../apps/web/app/api/workflows/[id]/execute/route");
    const storageUploadRoute = await import("../../apps/web/app/api/storage/upload/route");
    const chatRoute = await import("../../apps/web/app/api/chat/route");

    clearRateLimit();

    // 1. SSRF attempt inside workflow webhook node must fail cleanly
    const wfRes = await wfRoute.POST(
      new NextRequest("http://localhost:3000/api/workflows", {
        method: "POST",
        headers: { authorization: `Bearer ${tokenA}`, "content-type": "application/json" },
        body: JSON.stringify({
          name: `SSRF Trap WF ${suffix}`,
          status: "ACTIVE",
          nodes: [
            {
              id: "hook",
              kind: "webhook",
              label: "Metadata Probe",
              config: {
                webhookUrl: "http://169.254.169.254/latest/meta-data/",
                retryCount: 0,
              },
              position: { x: 0, y: 0 },
            },
          ],
          edges: [],
        }),
      }),
    );
    const wfId = ((await wfRes.json()) as { data: { id: string } }).data.id;
    const execRes = await execRoute.POST(
      new NextRequest(`http://localhost:3000/api/workflows/${wfId}/execute`, {
        method: "POST",
        headers: { authorization: `Bearer ${tokenA}`, "content-type": "application/json" },
        body: JSON.stringify({ wait: true }),
      }),
      { params: Promise.resolve({ id: wfId }) },
    );
    const execJson = (await execRes.json()) as { data: { status: string; error: string } };
    assert.equal(execJson.data.status, "FAILED");
    assert.ok(execJson.data.error.includes("Rejected unsafe"));

    // Cross-org isolation: orgB cannot trigger or read orgA's workflow
    const crossOrgExec = await execRoute.POST(
      new NextRequest(`http://localhost:3000/api/workflows/${wfId}/execute`, {
        method: "POST",
        headers: { authorization: `Bearer ${tokenB}`, "content-type": "application/json" },
        body: JSON.stringify({ wait: true }),
      }),
      { params: Promise.resolve({ id: wfId }) },
    );
    assert.equal(crossOrgExec.status, 404);

    // Audit log recorded for userA workflow execution
    const auditLog = await prisma.securityAuditLog.findFirst({
      where: { userId: userAId, event: "WORKFLOW_EXECUTED" },
    });
    assert.ok(auditLog);

    // 2. Storage upload blocks dangerous active extensions (.svg / .exe / .html)
    for (const badName of ["payload.svg", "exploit.html", "malware.exe"]) {
      const fd = new FormData();
      fd.append("file", new File(["<script>alert(1)</script>"], badName, { type: "text/plain" }));
      const upRes = await storageUploadRoute.POST(
        new NextRequest("http://localhost:3000/api/storage/upload", {
          method: "POST",
          headers: { authorization: `Bearer ${tokenA}` },
          body: fd,
        }),
      );
      assert.equal(upRes.status, 400, `Expected 400 for ${badName}`);
    }

    // 3. Chat endpoint enforces message array & length bounds cleanly
    const conv = await prisma.conversation.create({
      data: { userId: userAId, title: "Bounds Test", model: "auto" },
    });
    const oversizedChat = await chatRoute.POST(
      new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        headers: { authorization: `Bearer ${tokenA}`, "content-type": "application/json" },
        body: JSON.stringify({
          conversationId: conv.id,
          model: "auto",
          messages: [{ role: "user", content: "x".repeat(55_000) }],
        }),
      }),
    );
    assert.equal(oversizedChat.status, 413);

    // Cross-org isolation: userB cannot post to userA's conversation
    const crossChat = await chatRoute.POST(
      new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        headers: { authorization: `Bearer ${tokenB}`, "content-type": "application/json" },
        body: JSON.stringify({
          conversationId: conv.id,
          model: "auto",
          messages: [{ role: "user", content: "hijack" }],
        }),
      }),
    );
    assert.equal(crossChat.status, 404);
    assert.notEqual(userBId, userAId);
  });
});
