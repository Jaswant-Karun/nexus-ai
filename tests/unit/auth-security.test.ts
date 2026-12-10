import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

// Load local environment files when running via tsx --test (before dynamic imports)
function loadEnvFallback() {
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(process.cwd(), "apps/web/.env"),
    path.resolve(process.cwd(), "apps/web/.env.local"),
    path.resolve(process.cwd(), "../../.env"),
    path.resolve(process.cwd(), "../../.env.local"),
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
    process.env.JWT_SECRET = "nexus-test-jwt-secret-key-minimum-32-chars";
  }
}

loadEnvFallback();

type AuthMod = typeof import("../../apps/web/lib/auth.ts");
type RbacMod = typeof import("../../apps/web/lib/rbac.ts");
type PrismaMod = typeof import("../../apps/web/lib/prisma.ts");

describe("NEXUS AI authentication, RBAC, and token security", () => {
  const uniqueSuffix = Date.now().toString(36);
  const orgSlug = `sec-test-org-${uniqueSuffix}`;
  const memberEmail = `sec-member-${uniqueSuffix}@test.local`;
  const adminEmail = `sec-admin-${uniqueSuffix}@test.local`;

  let auth: AuthMod;
  let rbac: RbacMod;
  let prisma: PrismaMod["prisma"];
  let otpVerifyPost: typeof import("../../apps/web/app/api/auth/otp/verify/route.ts").POST;
  let forgotPasswordPost: typeof import("../../apps/web/app/api/auth/forgot-password/route.ts").POST;
  let resetPasswordPost: typeof import("../../apps/web/app/api/auth/reset-password/route.ts").POST;
  let adminSummaryGet: typeof import("../../apps/web/app/api/admin/summary/route.ts").GET;
  let exportTrainingGet: typeof import("../../apps/web/app/api/nexus-agent/export-training-data/route.ts").GET;
  let analyticsGet: typeof import("../../apps/web/app/api/analytics/route.ts").GET;
  let billingGet: typeof import("../../apps/web/app/api/billing/route.ts").GET;
  let notificationsGet: typeof import("../../apps/web/app/api/notifications/route.ts").GET;
  let profileGet: typeof import("../../apps/web/app/api/profile/route.ts").GET;
  let reportsGet: typeof import("../../apps/web/app/api/reports/route.ts").GET;

  let dbConnected = false;
  let orgId = "";
  let memberUserId = "";
  let adminUserId = "";

  before(async () => {
    auth = await import("../../apps/web/lib/auth.ts");
    rbac = await import("../../apps/web/lib/rbac.ts");
    ({ prisma } = await import("../../apps/web/lib/prisma.ts"));
    ({ POST: otpVerifyPost } = await import("../../apps/web/app/api/auth/otp/verify/route.ts"));
    ({ POST: forgotPasswordPost } = await import("../../apps/web/app/api/auth/forgot-password/route.ts"));
    ({ POST: resetPasswordPost } = await import("../../apps/web/app/api/auth/reset-password/route.ts"));
    ({ GET: adminSummaryGet } = await import("../../apps/web/app/api/admin/summary/route.ts"));
    ({ GET: exportTrainingGet } = await import("../../apps/web/app/api/nexus-agent/export-training-data/route.ts"));
    ({ GET: analyticsGet } = await import("../../apps/web/app/api/analytics/route.ts"));
    ({ GET: billingGet } = await import("../../apps/web/app/api/billing/route.ts"));
    ({ GET: notificationsGet } = await import("../../apps/web/app/api/notifications/route.ts"));
    ({ GET: profileGet } = await import("../../apps/web/app/api/profile/route.ts"));
    ({ GET: reportsGet } = await import("../../apps/web/app/api/reports/route.ts"));

    try {
      await prisma.$queryRaw`SELECT 1`;
      dbConnected = true;

      const org = await prisma.organization.create({
        data: { name: "Security Test Org", slug: orgSlug },
      });
      orgId = org.id;

      const pwHash = await auth.hashPassword("StrongPass#2026");
      const member = await prisma.user.create({
        data: {
          name: "Security Test Member",
          email: memberEmail,
          passwordHash: pwHash,
          role: "MEMBER",
          organizationId: org.id,
        },
      });
      memberUserId = member.id;

      const admin = await prisma.user.create({
        data: {
          name: "Security Test Admin",
          email: adminEmail,
          passwordHash: pwHash,
          role: "ADMIN",
          organizationId: org.id,
        },
      });
      adminUserId = admin.id;
    } catch {
      dbConnected = false;
    }
  });

  after(async () => {
    if (dbConnected && orgId) {
      await prisma.securityAuditLog.deleteMany({ where: { organizationId: orgId } });
      await prisma.apiToken.deleteMany({ where: { organizationId: orgId } });
      await prisma.verificationToken.deleteMany({
        where: { userId: { in: [memberUserId, adminUserId].filter(Boolean) } },
      });
      await prisma.userSession.deleteMany({
        where: { userId: { in: [memberUserId, adminUserId].filter(Boolean) } },
      });
      await prisma.user.deleteMany({ where: { organizationId: orgId } });
      await prisma.organization.deleteMany({ where: { id: orgId } });
    }
    if (prisma) {
      await prisma.$disconnect().catch(() => {});
    }
  });

  it("hashes passwords securely with bcrypt and rejects wrong passwords", async () => {
    const hash = await auth.hashPassword("MySecret!123");
    assert.notEqual(hash, "MySecret!123");
    assert.ok(hash.startsWith("$2"));
    assert.equal(await auth.comparePassword("MySecret!123", hash), true);
    assert.equal(await auth.comparePassword("WrongPass", hash), false);
  });

  it("rejects unauthenticated requests and expired or challenge JWTs", async () => {
    const unauthReq = new NextRequest("http://localhost:3000/api/admin/summary");
    const summaryRes = await adminSummaryGet(unauthReq);
    assert.equal(summaryRes.status, 401);

    const exportRes = await exportTrainingGet(
      new NextRequest("http://localhost:3000/api/nexus-agent/export-training-data"),
    );
    assert.equal(exportRes.status, 401);

    const expiredJwt = await auth.signToken(
      { sub: "usr-exp", email: memberEmail, name: "Member", role: "MEMBER", orgId: "org-1" },
      "-1s",
    );
    assert.equal(await auth.verifyToken(expiredJwt), null);

    const challenge = await auth.signChallengeToken("usr-2fa", memberEmail);
    assert.equal(await auth.verifyToken(challenge), null);
    const verifiedChallenge = await auth.verifyChallengeToken(challenge);
    assert.equal(verifiedChallenge?.sub, "usr-2fa");
  });

  it("enforces role-based access control on private/admin routes", async (t) => {
    const memberJwt = await auth.signToken({
      sub: memberUserId || "usr-member",
      email: memberEmail,
      name: "Member",
      role: "MEMBER",
      orgId: orgId || "org-1",
      authType: "jwt",
    });

    const memberReq = new NextRequest("http://localhost:3000/api/admin/summary", {
      headers: { Authorization: `Bearer ${memberJwt}` },
    });
    const forbiddenRes = await adminSummaryGet(memberReq);
    assert.equal(forbiddenRes.status, 403);

    if (!dbConnected) {
      t.skip("PostgreSQL unavailable for DB-backed admin summary 200 assertion");
      return;
    }

    const adminJwt = await auth.signToken({
      sub: adminUserId,
      email: adminEmail,
      name: "Admin",
      role: "ADMIN",
      orgId,
      authType: "jwt",
    });
    const adminReq = new NextRequest("http://localhost:3000/api/admin/summary", {
      headers: { Authorization: `Bearer ${adminJwt}` },
    });
    const okRes = await adminSummaryGet(adminReq);
    assert.equal(okRes.status, 200);
  });

  it("stores API tokens hashed, enforces scopes, updates lastUsedAt, and honors revocation and expiry", async (t) => {
    if (!dbConnected) {
      t.skip("PostgreSQL unavailable in current test environment");
      return;
    }

    const rawSecret = auth.generateOpaqueToken("nx_live_", 24);
    const tokenHash = auth.hashToken(rawSecret);

    const created = await prisma.apiToken.create({
      data: {
        userId: adminUserId,
        organizationId: orgId,
        name: "Test Scoped Key",
        prefix: `${rawSecret.slice(0, 12)}****************`,
        tokenHash,
        scopes: ["agents:execute"],
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    assert.notEqual(created.tokenHash, rawSecret);

    const verified = await auth.verifyApiToken(rawSecret);
    assert.ok(verified);
    assert.equal(verified.sub, adminUserId);
    assert.equal(verified.authType, "api_token");

    const afterUse = await prisma.apiToken.findUnique({ where: { id: created.id } });
    assert.ok(afterUse?.lastUsedAt);

    const exportDeniedReq = new NextRequest("http://localhost:3000/api/nexus-agent/export-training-data", {
      headers: { Authorization: `Bearer ${rawSecret}` },
    });
    const scopeCheck = await rbac.requireAuth(exportDeniedReq, {
      roles: ["ADMIN", "SYSTEM"],
      scope: "training:export",
    });
    assert.equal(scopeCheck.ok, false);
    if (!scopeCheck.ok) {
      assert.equal(scopeCheck.response.status, 403);
    }

    await prisma.apiToken.update({
      where: { id: created.id },
      data: { revokedAt: new Date() },
    });
    assert.equal(await auth.verifyApiToken(rawSecret), null);

    const expiredSecret = auth.generateOpaqueToken("nx_live_", 24);
    await prisma.apiToken.create({
      data: {
        userId: adminUserId,
        organizationId: orgId,
        name: "Expired Key",
        prefix: `${expiredSecret.slice(0, 12)}****************`,
        tokenHash: auth.hashToken(expiredSecret),
        scopes: ["*"],
        expiresAt: new Date(Date.now() - 5_000),
      },
    });
    assert.equal(await auth.verifyApiToken(expiredSecret), null);
  });

  it("persists, rotates, and revokes refresh sessions cleanly", async (t) => {
    if (!dbConnected) {
      t.skip("PostgreSQL unavailable in current test environment");
      return;
    }

    const session = await auth.createSession({
      id: memberUserId,
      email: memberEmail,
      name: "Security Test Member",
      role: "MEMBER",
      organizationId: orgId,
    });

    const rotated = await auth.rotateRefreshSession(session.refreshToken);
    assert.ok(rotated);
    assert.notEqual(rotated.refreshToken, session.refreshToken);

    const replay = await auth.rotateRefreshSession(session.refreshToken);
    assert.equal(replay, null);

    await auth.revokeSessionByRefreshToken(rotated.refreshToken);
    const afterLogout = await auth.rotateRefreshSession(rotated.refreshToken);
    assert.equal(afterLogout, null);
  });

  it("enforces OTP expiration, max attempt rate limiting, and single-use password reset tokens", async (t) => {
    if (!dbConnected) {
      t.skip("PostgreSQL unavailable in current test environment");
      return;
    }

    const expiredOtp = auth.generateNumericOtp(6);
    await prisma.verificationToken.create({
      data: {
        userId: memberUserId,
        email: memberEmail,
        type: "OTP_2FA",
        tokenHash: auth.hashToken(expiredOtp),
        expiresAt: new Date(Date.now() - 10_000),
      },
    });

    const challenge = await auth.signChallengeToken(memberUserId, memberEmail);
    const expiredRes = await otpVerifyPost(
      new NextRequest("http://localhost:3000/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: expiredOtp, challengeToken: challenge }),
      }),
    );
    assert.equal(expiredRes.status, 400);

    const activeOtp = auth.generateNumericOtp(6);
    await prisma.verificationToken.create({
      data: {
        userId: memberUserId,
        email: memberEmail,
        type: "OTP_2FA",
        tokenHash: auth.hashToken(`OTP_2FA:${memberEmail}:${activeOtp}`),
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });

    for (let i = 0; i < 5; i++) {
      const badRes = await otpVerifyPost(
        new NextRequest("http://localhost:3000/api/auth/otp/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: "000000", challengeToken: challenge }),
        }),
      );
      assert.equal(badRes.status, 401);
    }

    const lockedRes = await otpVerifyPost(
      new NextRequest("http://localhost:3000/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: activeOtp, challengeToken: challenge }),
      }),
    );
    assert.equal(lockedRes.status, 429);

    const rawReset = auth.generateOpaqueToken("nx_pr_", 24);
    await prisma.verificationToken.create({
      data: {
        userId: memberUserId,
        email: memberEmail,
        type: "PASSWORD_RESET",
        tokenHash: auth.hashToken(rawReset),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    const resetOk = await resetPasswordPost(
      new NextRequest("http://localhost:3000/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: rawReset, password: "NewStrongPass#2026" }),
      }),
    );
    assert.equal(resetOk.status, 200);

    const resetReplay = await resetPasswordPost(
      new NextRequest("http://localhost:3000/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: rawReset, password: "AnotherPass#2026" }),
      }),
    );
    assert.equal(resetReplay.status, 400);
  });

  it("fails closed (503) instead of simulating email delivery when mail env is absent", async () => {
    const prevResend = process.env.RESEND_API_KEY;
    const prevSmtpHost = process.env.SMTP_HOST;
    delete process.env.RESEND_API_KEY;
    delete process.env.SMTP_HOST;

    try {
      const res = await forgotPasswordPost(
        new NextRequest("http://localhost:3000/api/auth/forgot-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: memberEmail }),
        }),
      );
      assert.equal(res.status, 503);
    } finally {
      if (prevResend) process.env.RESEND_API_KEY = prevResend;
      if (prevSmtpHost) process.env.SMTP_HOST = prevSmtpHost;
    }
  });

  it("sets non-secure cookies on plain HTTP production localhost and secure cookies over HTTPS", () => {
    const httpReq = new NextRequest("http://localhost:3000/api/auth/login");
    assert.equal(auth.shouldUseSecureCookie(httpReq), false);

    const httpsProxyReq = new NextRequest("http://localhost:3000/api/auth/login", {
      headers: { "x-forwarded-proto": "https" },
    });
    assert.equal(auth.shouldUseSecureCookie(httpsProxyReq), true);

    const directHttpsReq = new NextRequest("https://nexus.example.com/api/auth/login");
    assert.equal(auth.shouldUseSecureCookie(directHttpsReq), true);
  });

  it("enforces requireAuth across analytics, billing, notifications, profile, and reports routes", async (t) => {
    const unauthUrl = "http://localhost:3000/api/analytics";
    for (const handler of [analyticsGet, billingGet, notificationsGet, profileGet, reportsGet]) {
      const res = await handler(new NextRequest(unauthUrl));
      assert.equal(res.status, 401);
    }

    if (!dbConnected) {
      t.skip("PostgreSQL unavailable for authenticated route verification");
      return;
    }

    const memberJwt = await auth.signToken({
      sub: memberUserId,
      email: memberEmail,
      name: "Member",
      role: "MEMBER",
      orgId,
      authType: "jwt",
    });

    for (const handler of [analyticsGet, billingGet, notificationsGet, profileGet, reportsGet]) {
      const res = await handler(
        new NextRequest(unauthUrl, {
          headers: { Authorization: `Bearer ${memberJwt}` },
        }),
      );
      assert.equal(res.status, 200);
    }
  });

  it("deduplicates silent 401 refresh and retries protected workflow requests cleanly", async () => {
    const { isProtectedRoutePath } = await import("../../apps/web/lib/protected-routes.ts");
    const { authFetchWithBase } = await import("../../apps/web/lib/auth-fetch.ts");

    assert.equal(isProtectedRoutePath("/workflow"), true);
    assert.equal(isProtectedRoutePath("/knowledge"), true);
    assert.equal(isProtectedRoutePath("/problem-understanding"), true);
    assert.equal(isProtectedRoutePath("/prompt-builder"), true);
    assert.equal(isProtectedRoutePath("/usage"), true);
    assert.equal(isProtectedRoutePath("/login"), false);
    assert.equal(isProtectedRoutePath("/"), false);

    const prevWindow = (globalThis as { window?: unknown }).window;
    let redirectTarget = "";
    (globalThis as { window?: unknown }).window = {
      location: {
        origin: "http://localhost:3000",
        pathname: "/workflow",
        search: "?agent=agent-orchestrator",
        replace: (url: string) => {
          redirectTarget = url;
        },
      },
    };

    try {
      let refreshed = false;
      let refreshCalls = 0;
      const fakeFetch = (async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url === "/api/auth/refresh") {
          refreshCalls += 1;
          await new Promise((r) => setTimeout(r, 15));
          refreshed = true;
          return new Response(JSON.stringify({ success: true }), { status: 200 });
        }
        if (!refreshed) {
          return new Response(JSON.stringify({ success: false, error: "Authentication required." }), { status: 401 });
        }
        return new Response(JSON.stringify({ workflow: { name: "Generated DAG" } }), { status: 200 });
      }) as typeof fetch;

      const [r1, r2] = await Promise.all([
        authFetchWithBase(fakeFetch, "/api/ai/api/v1/workflow-generator/generate", { method: "POST" }),
        authFetchWithBase(fakeFetch, "/api/auth/me"),
      ]);
      assert.equal(refreshCalls, 1);
      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.equal(redirectTarget, "");
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });
});
