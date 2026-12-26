import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { validateProductionEnvironment } from "../../apps/web/lib/env-validation";

if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = "nexus-test-jwt-secret-key-min-32-chars!!";
}
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/nexus_ai";
}

test.describe("NEXUS AI DevSecOps Environment & Configuration Security", () => {
  test("protects /api/health/config with admin RBAC and never leaks secret values", async () => {
    const { signToken } = await import("../../apps/web/lib/auth");
    const { GET } = await import("../../apps/web/app/api/health/config/route");

    const unauth = await GET(new NextRequest("http://localhost:3000/api/health/config"));
    assert.equal(unauth.status, 401);

    const memberJwt = await signToken({
      sub: "u_member",
      email: "member@nexus.test",
      name: "Member",
      role: "MEMBER",
      orgId: "org_1",
    });
    const forbidden = await GET(
      new NextRequest("http://localhost:3000/api/health/config", {
        headers: { Authorization: `Bearer ${memberJwt}` },
      }),
    );
    assert.equal(forbidden.status, 403);

    const prevKey = process.env.OPENAI_API_KEY;
    const sentinel = "sk-test-super-secret-sentinel-value-999";
    process.env.OPENAI_API_KEY = sentinel;

    try {
      const adminJwt = await signToken({
        sub: "u_admin",
        email: "admin@nexus.test",
        name: "Admin",
        role: "ADMIN",
        orgId: "org_1",
      });
      const ok = await GET(
        new NextRequest("http://localhost:3000/api/health/config", {
          headers: { Authorization: `Bearer ${adminJwt}` },
        }),
      );
      assert.equal(ok.status, 200);
      const rawText = await ok.text();
      assert.equal(rawText.includes(sentinel), false);
      assert.equal(rawText.includes(process.env.JWT_SECRET!), false);

      const parsed = JSON.parse(rawText) as {
        success: boolean;
        data: { variables: { OPENAI_API_KEY: boolean; JWT_SECRET: boolean } };
      };
      assert.equal(parsed.success, true);
      assert.equal(parsed.data.variables.OPENAI_API_KEY, true);
      assert.equal(parsed.data.variables.JWT_SECRET, true);
    } finally {
      if (prevKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevKey;
    }
  });

  test("validates dev vs prod env and verifies docker-compose forwards provider/mail/search keys", () => {
    const devRes = validateProductionEnvironment({
      NODE_ENV: "development",
      JWT_SECRET: "nexus-dev-jwt-secret-key-min-32-chars!!",
      DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/nexus_ai",
    });
    assert.equal(devRes.valid, true);

    const prodFail = validateProductionEnvironment({
      NODE_ENV: "production",
      JWT_SECRET: "short",
      DATABASE_URL: "invalid",
    });
    assert.equal(prodFail.valid, false);
    assert.ok(prodFail.errors.length >= 2);

    const composeRaw = fs.readFileSync(path.resolve(__dirname, "../../docker-compose.yml"), "utf8");
    for (const key of [
      "GOOGLE_AI_API_KEY",
      "OPENAI_API_KEY",
      "ANTHROPIC_API_KEY",
      "TAVILY_API_KEY",
      "SMTP_HOST",
      "SMTP_PASSWORD",
      "RESEND_API_KEY",
      "AUTH_COOKIE_SECURE",
      "PG_SSL",
      "CORS_ALLOWED_ORIGINS",
    ]) {
      assert.ok(composeRaw.includes(key), `docker-compose.yml missing ${key}`);
    }
  });
});
