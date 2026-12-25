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
}

loadEnvFallback();

describe("NEXUS AI Canonical Administration & RBAC Governance", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  let orgId = "";
  let createdOrgId = "";
  let adminUserId = "";
  let memberUserId = "";
  let tokenId = "";
  let adminToken = "";
  let memberToken = "";
  let guestToken = "";

  before(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { signToken, hashToken } = await import("../../apps/web/lib/auth");

    const org = await prisma.organization.create({
      data: { name: `Admin Gov Org ${suffix}`, slug: `admin-gov-${suffix}`, plan: "FREE" },
    });
    orgId = org.id;

    const admin = await prisma.user.create({
      data: {
        email: `gov-admin-${suffix}@nexus.test`,
        name: "Gov Admin",
        role: "ADMIN",
        organizationId: orgId,
      },
    });
    const member = await prisma.user.create({
      data: {
        email: `gov-member-${suffix}@nexus.test`,
        name: "Gov Member",
        role: "MEMBER",
        organizationId: orgId,
      },
    });
    const guest = await prisma.user.create({
      data: {
        email: `gov-guest-${suffix}@nexus.test`,
        name: "Gov Guest",
        role: "GUEST",
        organizationId: orgId,
      },
    });

    adminUserId = admin.id;
    memberUserId = member.id;

    const tok = await prisma.apiToken.create({
      data: {
        name: "TestGovToken",
        prefix: "nx_tok_test",
        tokenHash: hashToken(`nx_tok_secret_${suffix}`),
        scopes: ["agents:read"],
        userId: member.id,
        organizationId: orgId,
      },
    });
    tokenId = tok.id;

    adminToken = await signToken({ sub: admin.id, email: admin.email, name: admin.name, role: "ADMIN", orgId });
    memberToken = await signToken({ sub: member.id, email: member.email, name: member.name, role: "MEMBER", orgId });
    guestToken = await signToken({ sub: guest.id, email: guest.email, name: guest.name, role: "GUEST", orgId });
  });

  after(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    await prisma.securityAuditLog.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
    await prisma.featureFlag.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
    await prisma.adminPrompt.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
    await prisma.apiToken.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
    await prisma.userSession.deleteMany({ where: { user: { organizationId: orgId } } }).catch(() => undefined);
    await prisma.user.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
    await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
    if (createdOrgId) {
      await prisma.organization.delete({ where: { id: createdOrgId } }).catch(() => undefined);
    }
  });

  it("enforces strict 401/403 RBAC across all admin API routes", async () => {
    const routes = [
      await import("../../apps/web/app/api/admin/users/route"),
      await import("../../apps/web/app/api/admin/roles/route"),
      await import("../../apps/web/app/api/admin/organizations/route"),
      await import("../../apps/web/app/api/admin/billing/route"),
      await import("../../apps/web/app/api/admin/prompts/route"),
      await import("../../apps/web/app/api/admin/workflows/route"),
      await import("../../apps/web/app/api/admin/logs/route"),
      await import("../../apps/web/app/api/admin/security/route"),
      await import("../../apps/web/app/api/admin/features/route"),
      await import("../../apps/web/app/api/admin/settings/route"),
      await import("../../apps/web/app/api/admin/system/route"),
    ];

    for (const mod of routes) {
      const unauth = await mod.GET(new NextRequest("http://localhost:3000/api/admin/test"));
      assert.equal(unauth.status, 401);

      const memberDenied = await mod.GET(
        new NextRequest("http://localhost:3000/api/admin/test", {
          headers: { authorization: `Bearer ${memberToken}` },
        }),
      );
      assert.equal(memberDenied.status, 403);

      const guestDenied = await mod.GET(
        new NextRequest("http://localhost:3000/api/admin/test", {
          headers: { authorization: `Bearer ${guestToken}` },
        }),
      );
      assert.equal(guestDenied.status, 403);
    }
  });

  it("consolidates legacy apps/admin traffic via redirect and 410 API response", async () => {
    const { middleware: legacyAdminMiddleware } = await import("../../apps/admin/middleware");
    const pageRedirect = legacyAdminMiddleware(new NextRequest("http://localhost:3001/ai-models"));
    assert.equal(pageRedirect.status, 307);
    assert.ok(pageRedirect.headers.get("location")?.endsWith("/admin/models"));

    const apiGone = legacyAdminMiddleware(new NextRequest("http://localhost:3001/api/users"));
    assert.equal(apiGone.status, 410);
  });

  it("executes all admin CRUD, toggles, RBAC updates, security actions & writes audit logs without leaking secrets", async () => {
    const usersMod = await import("../../apps/web/app/api/admin/users/route");
    const rolesMod = await import("../../apps/web/app/api/admin/roles/route");
    const orgsMod = await import("../../apps/web/app/api/admin/organizations/route");
    const billingMod = await import("../../apps/web/app/api/admin/billing/route");
    const modelsMod = await import("../../apps/web/app/api/admin/models/route");
    const promptsMod = await import("../../apps/web/app/api/admin/prompts/route");
    const logsMod = await import("../../apps/web/app/api/admin/logs/route");
    const secMod = await import("../../apps/web/app/api/admin/security/route");
    const featMod = await import("../../apps/web/app/api/admin/features/route");
    const setMod = await import("../../apps/web/app/api/admin/settings/route");
    const sysMod = await import("../../apps/web/app/api/admin/system/route");

    const authHeaders = {
      "content-type": "application/json",
      authorization: `Bearer ${adminToken}`,
    };

    // 1. User role update + self-demotion guard
    const selfDemote = await usersMod.PATCH(
      new NextRequest("http://localhost:3000/api/admin/users", {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ userId: adminUserId, role: "MEMBER" }),
      }),
    );
    assert.equal(selfDemote.status, 400);

    const promoteMember = await usersMod.PATCH(
      new NextRequest("http://localhost:3000/api/admin/users", {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ userId: memberUserId, role: "GUEST" }),
      }),
    );
    assert.equal(promoteMember.status, 200);

    // 2. RBAC permission matrix
    const rbacGet = await rolesMod.GET(
      new NextRequest("http://localhost:3000/api/admin/roles", { headers: authHeaders }),
    );
    assert.equal(rbacGet.status, 200);
    const sysImmutable = await rolesMod.PUT(
      new NextRequest("http://localhost:3000/api/admin/roles", {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify({ role: "SYSTEM", permissions: [] }),
      }),
    );
    assert.equal(sysImmutable.status, 400);

    // 3. Organization + Billing plan upgrade
    const newOrgRes = await orgsMod.POST(
      new NextRequest("http://localhost:3000/api/admin/organizations", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ name: `SubTenant ${suffix}`, plan: "PRO" }),
      }),
    );
    assert.equal(newOrgRes.status, 201);
    const newOrgJson = (await newOrgRes.json()) as { data: { id: string } };
    createdOrgId = newOrgJson.data.id;

    const billPatch = await billingMod.PATCH(
      new NextRequest("http://localhost:3000/api/admin/billing", {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ organizationId: orgId, plan: "ENTERPRISE" }),
      }),
    );
    assert.equal(billPatch.status, 200);

    // 4. Models config + ensure no real API key secrets leak
    process.env.OPENAI_API_KEY = "sk-supersecret-should-never-appear-in-response-9999";
    const modelsRes = await modelsMod.GET(
      new NextRequest("http://localhost:3000/api/admin/models", { headers: authHeaders }),
    );
    assert.equal(modelsRes.status, 200);
    const modelsText = await modelsRes.text();
    assert.equal(modelsText.includes("sk-supersecret"), false);

    // 5. Prompt CRUD + version increment
    const promptCreate = await promptsMod.POST(
      new NextRequest("http://localhost:3000/api/admin/prompts", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          name: `Policy ${suffix}`,
          scope: "GLOBAL",
          category: "SAFETY",
          enforcement: "STRICT",
          content: "Always cite verified database records.",
        }),
      }),
    );
    assert.equal(promptCreate.status, 201);
    const promptJson = (await promptCreate.json()) as { data: { id: string } };
    const promptPatch = await promptsMod.PATCH(
      new NextRequest("http://localhost:3000/api/admin/prompts", {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({
          id: promptJson.data.id,
          content: "Updated policy: always cite verified database records and omit secrets.",
        }),
      }),
    );
    assert.equal(promptPatch.status, 200);
    const promptUpdated = (await promptPatch.json()) as { data: { version: number } };
    assert.equal(promptUpdated.data.version, 2);

    // 6. Feature flags toggle & Settings update
    const flagsGet = await featMod.GET(
      new NextRequest("http://localhost:3000/api/admin/features", { headers: authHeaders }),
    );
    const flagsJson = (await flagsGet.json()) as { data: Array<{ id: string; enabled: boolean }> };
    const firstFlag = flagsJson.data[0];
    const flagToggle = await featMod.PATCH(
      new NextRequest("http://localhost:3000/api/admin/features", {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ id: firstFlag.id, enabled: !firstFlag.enabled }),
      }),
    );
    assert.equal(flagToggle.status, 200);

    const setRes = await setMod.PATCH(
      new NextRequest("http://localhost:3000/api/admin/settings", {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ globalRateLimitPerMin: 1500 }),
      }),
    );
    assert.equal(setRes.status, 200);

    // 7. Security posture & token revocation (no tokenHash in JSON)
    const secGet = await secMod.GET(
      new NextRequest("http://localhost:3000/api/admin/security", { headers: authHeaders }),
    );
    const secText = await secGet.text();
    assert.equal(secGet.status, 200);
    assert.equal(secText.includes("tokenHash"), false);
    assert.equal(secText.includes("refreshTokenHash"), false);

    const revokeTok = await secMod.POST(
      new NextRequest("http://localhost:3000/api/admin/security", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "revoke_token", id: tokenId }),
      }),
    );
    assert.equal(revokeTok.status, 200);

    // 8. System health probe
    const sysRes = await sysMod.GET(
      new NextRequest("http://localhost:3000/api/admin/system", { headers: authHeaders }),
    );
    assert.equal(sysRes.status, 200);
    const sysJson = (await sysRes.json()) as {
      data: { services: Array<{ id: string; status: string }> };
    };
    assert.equal(sysJson.data.services.find((s) => s.id === "postgres")?.status, "healthy");

    // 9. Audit logs verification + CSV
    const logsRes = await logsMod.GET(
      new NextRequest("http://localhost:3000/api/admin/logs?event=admin.", { headers: authHeaders }),
    );
    assert.equal(logsRes.status, 200);
    const logsJson = (await logsRes.json()) as { data: Array<{ event: string }> };
    const events = logsJson.data.map((l) => l.event);
    assert.ok(events.includes("admin.user_updated"));
    assert.ok(events.includes("admin.billing_plan_updated"));
    assert.ok(events.includes("admin.prompt_created"));
    assert.ok(events.includes("admin.feature_flag_updated"));
    assert.ok(events.includes("admin.settings_updated"));
    assert.ok(events.includes("admin.api_token_revoked"));

    const csvLogs = await logsMod.GET(
      new NextRequest("http://localhost:3000/api/admin/logs?format=csv", { headers: authHeaders }),
    );
    assert.equal(csvLogs.status, 200);
    assert.ok(csvLogs.headers.get("content-type")?.includes("text/csv"));
  });
});
