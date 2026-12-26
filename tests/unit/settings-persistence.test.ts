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

describe("NEXUS AI User & Organization Settings Persistence", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  let orgId = "";
  let adminToken = "";
  let memberToken = "";

  before(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { signToken } = await import("../../apps/web/lib/auth");

    const org = await prisma.organization.create({
      data: { name: `Settings Org ${suffix}`, slug: `settings-org-${suffix}` },
    });
    orgId = org.id;

    const admin = await prisma.user.create({
      data: {
        email: `settings-admin-${suffix}@nexus.test`,
        name: "Settings Admin",
        role: "ADMIN",
        organizationId: org.id,
      },
    });
    const member = await prisma.user.create({
      data: {
        email: `settings-member-${suffix}@nexus.test`,
        name: "Settings Member",
        role: "MEMBER",
        organizationId: org.id,
      },
    });

    adminToken = await signToken({
      sub: admin.id,
      email: admin.email,
      name: admin.name,
      role: admin.role,
      orgId: org.id,
    });
    memberToken = await signToken({
      sub: member.id,
      email: member.email,
      name: member.name,
      role: member.role,
      orgId: org.id,
    });
  });

  after(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    if (orgId) {
      await prisma.securityAuditLog.deleteMany({ where: { organizationId: orgId } });
      await prisma.user.deleteMany({ where: { organizationId: orgId } });
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  });

  it("returns default user settings and persists updates across reloads", async () => {
    const { GET: userGet, PATCH: userPatch } = await import("../../apps/web/app/api/settings/user/route");

    const unauth = await userGet(new NextRequest("http://localhost:3000/api/settings/user"));
    assert.equal(unauth.status, 401);

    const defRes = await userGet(
      new NextRequest("http://localhost:3000/api/settings/user", {
        headers: { Authorization: `Bearer ${memberToken}` },
      }),
    );
    assert.equal(defRes.status, 200);
    const defJson = (await defRes.json()) as {
      data: { ai: { defaultChatModel: string; maxTokens: number }; ui: { theme: string } };
    };
    assert.equal(defJson.data.ai.defaultChatModel, "auto");
    assert.equal(defJson.data.ai.maxTokens, 4096);
    assert.equal(defJson.data.ui.theme, "dark");

    const patchRes = await userPatch(
      new NextRequest("http://localhost:3000/api/settings/user", {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${memberToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ai: { defaultChatModel: "gemini-2.5-pro", defaultTemperature: 0.35, maxTokens: 8192 },
          ui: { theme: "slate", streamAudio: false },
        }),
      }),
    );
    assert.equal(patchRes.status, 200);

    const reloadRes = await userGet(
      new NextRequest("http://localhost:3000/api/settings/user", {
        headers: { Authorization: `Bearer ${memberToken}` },
      }),
    );
    assert.equal(reloadRes.status, 200);
    const reloadJson = (await reloadRes.json()) as {
      data: {
        ai: { defaultChatModel: string; defaultTemperature: number; maxTokens: number };
        ui: { theme: string; streamAudio: boolean };
      };
    };
    assert.equal(reloadJson.data.ai.defaultChatModel, "gemini-2.5-pro");
    assert.equal(reloadJson.data.ai.defaultTemperature, 0.35);
    assert.equal(reloadJson.data.ai.maxTokens, 8192);
    assert.equal(reloadJson.data.ui.theme, "slate");
    assert.equal(reloadJson.data.ui.streamAudio, false);
  });

  it("enforces admin RBAC, validates invalid settings, persists org updates, and logs audits", async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { GET: orgGet, PATCH: orgPatch } = await import("../../apps/web/app/api/settings/organization/route");
    const { PATCH: userPatch } = await import("../../apps/web/app/api/settings/user/route");

    // Non-admin member cannot update organization/agent/storage settings
    const forbidden = await orgPatch(
      new NextRequest("http://localhost:3000/api/settings/organization", {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${memberToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ agents: { maxConcurrency: 12 } }),
      }),
    );
    assert.equal(forbidden.status, 403);

    // Invalid user & org values rejected with 400
    const badTemp = await userPatch(
      new NextRequest("http://localhost:3000/api/settings/user", {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ai: { defaultTemperature: 9.5 } }),
      }),
    );
    assert.equal(badTemp.status, 400);

    const badChunk = await orgPatch(
      new NextRequest("http://localhost:3000/api/settings/organization", {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ storage: { chunkSize: 10 } }),
      }),
    );
    assert.equal(badChunk.status, 400);

    // Admin updates org general, storage, agents, and security settings
    const okPatch = await orgPatch(
      new NextRequest("http://localhost:3000/api/settings/organization", {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: `Updated Org ${suffix}`,
          general: { timezone: "Asia/Kolkata", language: "en-GB" },
          storage: { vectorBackend: "qdrant", chunkSize: 1024, chunkOverlap: 128, autoReindex: false },
          agents: { maxConcurrency: 8, consensusThreshold: 0.9, autoFallback: true, sandboxIsolation: true },
          security: { enforce2fa: true, enforceSso: false },
        }),
      }),
    );
    assert.equal(okPatch.status, 200);

    const reload = await orgGet(
      new NextRequest("http://localhost:3000/api/settings/organization", {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
    );
    assert.equal(reload.status, 200);
    const reloadJson = (await reload.json()) as {
      data: {
        name: string;
        preferences: {
          general: { timezone: string; language: string };
          storage: { chunkSize: number; autoReindex: boolean };
          agents: { maxConcurrency: number; consensusThreshold: number };
          security: { enforce2fa: boolean };
        };
      };
    };
    assert.equal(reloadJson.data.name, `Updated Org ${suffix}`);
    assert.equal(reloadJson.data.preferences.general.timezone, "Asia/Kolkata");
    assert.equal(reloadJson.data.preferences.storage.chunkSize, 1024);
    assert.equal(reloadJson.data.preferences.agents.maxConcurrency, 8);
    assert.equal(reloadJson.data.preferences.security.enforce2fa, true);

    const audit = await prisma.securityAuditLog.findFirst({
      where: { organizationId: orgId, event: "ORGANIZATION_SETTINGS_UPDATED" },
    });
    assert.ok(audit);
  });
});
