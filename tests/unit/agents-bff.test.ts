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
      if (!process.env[key]) {
        process.env[key] = val;
      }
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

describe("NEXUS AI Specialized Agents BFF & CRUD", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  let orgId = "";
  let memberToken = "";
  let guestToken = "";

  before(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { signToken } = await import("../../apps/web/lib/auth");

    const org = await prisma.organization.create({
      data: { name: `Agents Test Org ${suffix}`, slug: `agents-test-org-${suffix}` },
    });
    orgId = org.id;

    const member = await prisma.user.create({
      data: {
        email: `agent-member-${suffix}@nexus.test`,
        name: "Agent Member",
        role: "MEMBER",
        organizationId: org.id,
      },
    });
    const guest = await prisma.user.create({
      data: {
        email: `agent-guest-${suffix}@nexus.test`,
        name: "Agent Guest",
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
      await prisma.agent.deleteMany({ where: { organizationId: orgId } });
      await prisma.user.deleteMany({ where: { organizationId: orgId } });
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
    }
  });

  it("enforces authentication and RBAC across agent BFF endpoints", async () => {
    const catalogRoute = await import("../../apps/web/app/api/agents/catalog/route");
    const runRoute = await import("../../apps/web/app/api/agents/run/route");
    const regDetailRoute = await import("../../apps/web/app/api/agents/registry/[type]/route");
    const execRoute = await import("../../apps/web/app/api/agents/executions/route");

    const unauthCatalog = await catalogRoute.GET(new NextRequest("http://localhost:3000/api/agents/catalog"));
    assert.equal(unauthCatalog.status, 401);

    const unauthExec = await execRoute.GET(new NextRequest("http://localhost:3000/api/agents/executions"));
    assert.equal(unauthExec.status, 401);

    const guestRun = await runRoute.POST(
      new NextRequest("http://localhost:3000/api/agents/run", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${guestToken}`,
        },
        body: JSON.stringify({ agent_type: "analytics", task: "Check KPIs" }),
      }),
    );
    assert.equal(guestRun.status, 403);

    const guestPatch = await regDetailRoute.PATCH(
      new NextRequest("http://localhost:3000/api/agents/registry/analytics", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${guestToken}`,
        },
        body: JSON.stringify({ enabled: false }),
      }),
      { params: Promise.resolve({ type: "analytics" }) },
    );
    assert.equal(guestPatch.status, 403);
  });

  it("validates payloads and proxies registry, run, executions, and logs cleanly", async () => {
    const catalogRoute = await import("../../apps/web/app/api/agents/catalog/route");
    const runRoute = await import("../../apps/web/app/api/agents/run/route");
    const regDetailRoute = await import("../../apps/web/app/api/agents/registry/[type]/route");
    const execRoute = await import("../../apps/web/app/api/agents/executions/route");
    const logsRoute = await import("../../apps/web/app/api/agents/logs/route");

    const invalidRun = await runRoute.POST(
      new NextRequest("http://localhost:3000/api/agents/run", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({ agent_type: "analytics", task: "" }),
      }),
    );
    assert.equal(invalidRun.status, 400);

    const calls: Array<{ url: string; method: string; headers: Headers }> = [];
    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const headers = new Headers(init?.headers);
        calls.push({ url, method: init?.method || "GET", headers });

        if (url.endsWith("/api/v1/agents/list") || url.endsWith("/api/v1/agents/registry")) {
          return new Response(JSON.stringify({ total: 13, agents: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (url.endsWith("/api/v1/agents/analytics")) {
          return new Response(JSON.stringify({ agent: { type: "analytics", enabled: true } }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (url.endsWith("/api/v1/agents/run")) {
          return new Response(
            JSON.stringify({ execution_id: "exec_1", agent_type: "analytics", success: true, answer: "ok" }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (url.includes("/api/v1/agents/executions")) {
          return new Response(JSON.stringify({ total: 1, executions: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (url.includes("/api/v1/agents/logs")) {
          return new Response(JSON.stringify({ total: 0, logs: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response("Not found", { status: 404 });
      },
    );

    try {
      const cat = await catalogRoute.GET(
        new NextRequest("http://localhost:3000/api/agents/catalog", {
          headers: { authorization: `Bearer ${memberToken}` },
        }),
      );
      assert.equal(cat.status, 200);

      const det = await regDetailRoute.GET(
        new NextRequest("http://localhost:3000/api/agents/registry/analytics", {
          headers: { authorization: `Bearer ${memberToken}` },
        }),
        { params: Promise.resolve({ type: "analytics" }) },
      );
      assert.equal(det.status, 200);

      const run = await runRoute.POST(
        new NextRequest("http://localhost:3000/api/agents/run", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${memberToken}` },
          body: JSON.stringify({ agent_type: "analytics", task: "Analyze churn" }),
        }),
      );
      assert.equal(run.status, 200);
      assert.equal(calls.at(-1)?.headers.get("X-Org-Id"), orgId);

      const execs = await execRoute.GET(
        new NextRequest("http://localhost:3000/api/agents/executions?agent_type=analytics", {
          headers: { authorization: `Bearer ${memberToken}` },
        }),
      );
      assert.equal(execs.status, 200);

      const logs = await logsRoute.GET(
        new NextRequest("http://localhost:3000/api/agents/logs?limit=10", {
          headers: { authorization: `Bearer ${memberToken}` },
        }),
      );
      assert.equal(logs.status, 200);
    } finally {
      fetchMock.mock.restore();
    }
  });

  it("supports authenticated custom Prisma agents CRUD scoped by organization", async () => {
    const agentsRoute = await import("../../apps/web/app/api/agents/route");
    const agentByIdRoute = await import("../../apps/web/app/api/agents/[id]/route");

    const createRes = await agentsRoute.POST(
      new NextRequest("http://localhost:3000/api/agents", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          name: `Custom Analyst ${suffix}`,
          description: "Org-specific metric reviewer",
          config: { model: "auto", temperature: 0.2 },
        }),
      }),
    );
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { data: { id: string } };
    const id = created.data.id;

    const listRes = await agentsRoute.GET(
      new NextRequest("http://localhost:3000/api/agents", {
        headers: { authorization: `Bearer ${memberToken}` },
      }),
    );
    assert.equal(listRes.status, 200);
    const listed = (await listRes.json()) as { data: Array<{ id: string }> };
    assert.ok(listed.data.some((a) => a.id === id));

    const patchRes = await agentByIdRoute.PATCH(
      new NextRequest(`http://localhost:3000/api/agents/${id}`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({ description: "Updated metric reviewer" }),
      }),
      { params: Promise.resolve({ id }) },
    );
    assert.equal(patchRes.status, 200);

    const delRes = await agentByIdRoute.DELETE(
      new NextRequest(`http://localhost:3000/api/agents/${id}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${memberToken}` },
      }),
      { params: Promise.resolve({ id }) },
    );
    assert.equal(delRes.status, 200);
  });
});
