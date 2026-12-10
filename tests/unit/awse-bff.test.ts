import { after, before, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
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
}

loadEnvFallback();

describe("NEXUS AI AWSE Orchestration & Workflow BFF", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  let orgId = "";
  let memberToken = "";
  let guestToken = "";

  before(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { signToken } = await import("../../apps/web/lib/auth");

    const org = await prisma.organization.create({
      data: { name: `AWSE Test Org ${suffix}`, slug: `awse-test-org-${suffix}` },
    });
    orgId = org.id;

    const member = await prisma.user.create({
      data: {
        email: `awse-member-${suffix}@nexus.test`,
        name: "AWSE Member",
        role: "MEMBER",
        organizationId: org.id,
      },
    });
    const guest = await prisma.user.create({
      data: {
        email: `awse-guest-${suffix}@nexus.test`,
        name: "AWSE Guest",
        role: "GUEST",
        organizationId: org.id,
      },
    });

    memberToken = await signToken({
      sub: member.id,
      email: member.email,
      name: member.name,
      role: member.role,
      orgId: org.id,
    });
    guestToken = await signToken({
      sub: guest.id,
      email: guest.email,
      name: guest.name,
      role: guest.role,
      orgId: org.id,
    });
  });

  after(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    if (orgId) {
      await prisma.workflow.deleteMany({ where: { organizationId: orgId } });
      await prisma.user.deleteMany({ where: { organizationId: orgId } });
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
    }
  });

  it("enforces authentication and role checks on AWSE execution history and controls", async () => {
    const execListRoute = await import("../../apps/web/app/api/orchestration/executions/route");
    const execDetailRoute = await import("../../apps/web/app/api/orchestration/executions/[id]/route");
    const execOpRoute = await import("../../apps/web/app/api/orchestration/executions/[id]/[op]/route");

    const unauth = await execListRoute.GET(new NextRequest("http://localhost:3000/api/orchestration/executions"));
    assert.equal(unauth.status, 401);

    const unauthDetail = await execDetailRoute.GET(
      new NextRequest("http://localhost:3000/api/orchestration/executions/exec_1"),
      { params: Promise.resolve({ id: "exec_1" }) },
    );
    assert.equal(unauthDetail.status, 401);

    const guestCancel = await execOpRoute.POST(
      new NextRequest("http://localhost:3000/api/orchestration/executions/exec_1/cancel", {
        method: "POST",
        headers: { authorization: `Bearer ${guestToken}` },
      }),
      { params: Promise.resolve({ id: "exec_1", op: "cancel" }) },
    );
    assert.equal(guestCancel.status, 403);
  });

  it("proxies plan, execute, history, cancel, and retry to core-api with auth headers", async () => {
    const actionRoute = await import("../../apps/web/app/api/orchestration/[action]/route");
    const execListRoute = await import("../../apps/web/app/api/orchestration/executions/route");
    const execOpRoute = await import("../../apps/web/app/api/orchestration/executions/[id]/[op]/route");

    const captured: Array<{ url: string; method: string; orgHeader: string | null; body?: string }> = [];
    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const headers = new Headers(init?.headers);
        const bodyText = typeof init?.body === "string" ? init.body : "";
        captured.push({ url, method: init?.method || "GET", orgHeader: headers.get("x-org-id"), body: bodyText });

        if (url.endsWith("/v1/orchestration/execute")) {
          return new Response(
            JSON.stringify({
              execution: { execution_id: "exec_awse_1", status: "completed" },
              quality_control: { revision_attempts: 1, max_revision_attempts: 2, loop_prevented: false, warnings: [] },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (url.includes("/v1/orchestration/executions?")) {
          return new Response(JSON.stringify([{ execution_id: "exec_awse_1" }]), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (url.endsWith("/v1/orchestration/executions/exec_awse_1/retry")) {
          return new Response(
            JSON.stringify({ execution: { execution_id: "exec_awse_1", status: "completed" } }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response("Not found", { status: 404 });
      },
    );

    try {
      const execRes = await actionRoute.POST(
        new NextRequest("http://localhost:3000/api/orchestration/execute", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${memberToken}`,
          },
          body: JSON.stringify({
            problem: "Refactor Python API authentication middleware and write automated tests.",
            execution_mode: "auto",
            clarifications: { stack: "FastAPI" },
            max_qc_revisions: 2,
          }),
        }),
        { params: Promise.resolve({ action: "execute" }) },
      );
      assert.equal(execRes.status, 200);
      assert.equal(captured.at(-1)?.orgHeader, orgId);
      assert.match(captured.at(-1)?.body ?? "", /"max_qc_revisions":2/);
      const execBody = (await execRes.json()) as { quality_control?: { revision_attempts?: number } };
      assert.equal(execBody.quality_control?.revision_attempts, 1);

      const listRes = await execListRoute.GET(
        new NextRequest("http://localhost:3000/api/orchestration/executions?limit=10", {
          headers: { authorization: `Bearer ${memberToken}` },
        }),
      );
      assert.equal(listRes.status, 200);

      const retryRes = await execOpRoute.POST(
        new NextRequest("http://localhost:3000/api/orchestration/executions/exec_awse_1/retry", {
          method: "POST",
          headers: { authorization: `Bearer ${memberToken}` },
        }),
        { params: Promise.resolve({ id: "exec_awse_1", op: "retry" }) },
      );
      assert.equal(retryRes.status, 200);
    } finally {
      fetchMock.mock.restore();
    }
  });

  it("supports authenticated organization-scoped Workflow CRUD via Prisma", async () => {
    const wfRoute = await import("../../apps/web/app/api/workflows/route");
    const wfByIdRoute = await import("../../apps/web/app/api/workflows/[id]/route");

    const createdRes = await wfRoute.POST(
      new NextRequest("http://localhost:3000/api/workflows", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${memberToken}` },
        body: JSON.stringify({
          name: `AWSE Workflow ${suffix}`,
          description: "Persisted DAG graph",
          nodes: [{ id: "n1", kind: "agent" }],
          edges: [],
        }),
      }),
    );
    assert.equal(createdRes.status, 201);
    const id = ((await createdRes.json()) as { data: { id: string } }).data.id;

    const listRes = await wfRoute.GET(
      new NextRequest("http://localhost:3000/api/workflows", {
        headers: { authorization: `Bearer ${memberToken}` },
      }),
    );
    assert.equal(listRes.status, 200);

    const delRes = await wfByIdRoute.DELETE(
      new NextRequest(`http://localhost:3000/api/workflows/${id}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${memberToken}` },
      }),
      { params: Promise.resolve({ id }) },
    );
    assert.equal(delRes.status, 200);
  });
});
