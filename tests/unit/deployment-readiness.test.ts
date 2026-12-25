import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import http from "node:http";
import { NextRequest, NextResponse } from "next/server";
import {
  validateProductionEnvironment,
  isWeakJwtSecret,
  isTrustedOrigin,
} from "../../apps/web/lib/env-validation";
import { pingRedis, acquireRedisLock } from "../../apps/web/lib/redis";
import { checkRateLimitAsync, clearRateLimit } from "../../apps/web/lib/rate-limit";
import { captureServerError } from "../../apps/web/lib/error-monitoring";
import { applyCorsHeaders, applySecurityHeaders } from "../../apps/web/middleware";

function loadEnvFallback() {
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), ".env.local"),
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
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

loadEnvFallback();

test.describe("NEXUS AI Production Deployment Readiness", () => {
  test("validates production secrets, HTTPS, Redis, Qdrant, and externalized workers", () => {
    assert.equal(isWeakJwtSecret("short"), true);
    assert.equal(isWeakJwtSecret("change-this-to-a-long-random-secret-in-production"), true);

    const badProd = validateProductionEnvironment({
      NODE_ENV: "production",
      JWT_SECRET: "nexus-enterprise-jwt-super-secret-key-2026",
      DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/nexus_ai",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    });
    assert.equal(badProd.valid, false);
    assert.ok(badProd.errors.some((e) => e.includes("JWT_SECRET")));
    assert.ok(badProd.warnings.length >= 2);

    const goodProd = validateProductionEnvironment({
      NODE_ENV: "production",
      JWT_SECRET: "a9f8e7d6c5b4a39281706f5e4d3c2b1a0987654321fedcba9876543210abcdef",
      DATABASE_URL: "postgresql://nexus:strongpass@db.example.com:5432/nexus_ai?sslmode=require",
      REDIS_URL: "rediss://default:pass@redis.example.com:6379",
      QDRANT_URL: "https://qdrant.example.com:6333",
      QDRANT_API_KEY: "qdrant-live-key",
      GOOGLE_AI_API_KEY: "AIza-test-configured",
      NEXT_PUBLIC_APP_URL: "https://app.example.com",
      DISABLE_BG_JOB_WORKER: "1",
    });
    assert.equal(goodProd.valid, true);
    assert.equal(goodProd.errors.length, 0);
    assert.equal(goodProd.warnings.length, 0);
    assert.equal(goodProd.checks.cookieSecure, true);
    assert.equal(goodProd.checks.bgWorkerExternalized, true);
  });

  test("builds PostgreSQL pool config with SSL and pool bounds", async () => {
    const { buildPgPoolConfig } = await import("../../apps/web/lib/prisma");
    const sslCfg = buildPgPoolConfig("postgresql://u:p@db.example.com:5432/db?sslmode=require", {
      PG_POOL_MAX: "32",
      PG_POOL_IDLE_TIMEOUT_MS: "15000",
      PG_POOL_CONNECT_TIMEOUT_MS: "4000",
    } as unknown as NodeJS.ProcessEnv);
    assert.equal(sslCfg.max, 32);
    assert.equal(sslCfg.idleTimeoutMillis, 15000);
    assert.equal(sslCfg.connectionTimeoutMillis, 4000);
    assert.ok(sslCfg.ssl && typeof sslCfg.ssl === "object");

    const localCfg = buildPgPoolConfig("postgresql://postgres:postgres@localhost:5432/nexus_ai", {
      PG_SSL: "false",
    } as unknown as NodeJS.ProcessEnv);
    assert.equal(localCfg.ssl, undefined);
  });

  test("supports Redis RESP health probe, distributed rate limits, locks, and offline fallback", async () => {
    const counters = new Map<string, number>();
    const locks = new Set<string>();

    const server = net.createServer((socket) => {
      let buf = "";
      socket.on("data", (chunk) => {
        buf += chunk.toString("utf8");
        while (buf.includes("\r\n")) {
          const match = buf.match(/^\*(\d+)\r\n/);
          if (!match) break;
          const count = Number.parseInt(match[1], 10);
          let pos = match[0].length;
          const parts: string[] = [];
          let incomplete = false;
          for (let i = 0; i < count; i++) {
            const lenEnd = buf.indexOf("\r\n", pos);
            if (lenEnd === -1) {
              incomplete = true;
              break;
            }
            const len = Number.parseInt(buf.slice(pos + 1, lenEnd), 10);
            const valStart = lenEnd + 2;
            const valEnd = valStart + len;
            if (buf.length < valEnd + 2) {
              incomplete = true;
              break;
            }
            parts.push(buf.slice(valStart, valEnd));
            pos = valEnd + 2;
          }
          if (incomplete) break;
          buf = buf.slice(pos);

          const cmd = (parts[0] ?? "").toUpperCase();
          if (cmd === "PING") {
            socket.write("+PONG\r\n");
          } else if (cmd === "INCR") {
            const k = parts[1] ?? "";
            const next = (counters.get(k) ?? 0) + 1;
            counters.set(k, next);
            socket.write(`:${next}\r\n`);
          } else if (cmd === "TTL") {
            socket.write(":60\r\n");
          } else if (cmd === "EXPIRE") {
            socket.write(":1\r\n");
          } else if (cmd === "SET" && parts.includes("NX")) {
            const k = parts[1] ?? "";
            if (locks.has(k)) {
              socket.write("$-1\r\n");
            } else {
              locks.add(k);
              socket.write("+OK\r\n");
            }
          } else {
            socket.write("+OK\r\n");
          }
        }
      });
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as net.AddressInfo;
    const redisUrl = `redis://127.0.0.1:${addr.port}`;

    try {
      const ping = await pingRedis(redisUrl);
      assert.equal(ping.status, "ready");

      const r1 = await checkRateLimitAsync("deploy:user1", 2, 60_000, redisUrl);
      const r2 = await checkRateLimitAsync("deploy:user1", 2, 60_000, redisUrl);
      const r3 = await checkRateLimitAsync("deploy:user1", 2, 60_000, redisUrl);
      assert.equal(r1.backend, "redis");
      assert.equal(r1.allowed, true);
      assert.equal(r2.allowed, true);
      assert.equal(r3.allowed, false);

      assert.equal(await acquireRedisLock("nx:lock:test", "worker-1", 30, redisUrl), true);
      assert.equal(await acquireRedisLock("nx:lock:test", "worker-2", 30, redisUrl), false);
    } finally {
      server.close();
    }

    // Fallback cleanly to memory when Redis URL is unreachable
    clearRateLimit("deploy:fallback");
    const fallback = await checkRateLimitAsync("deploy:fallback", 2, 60_000, "redis://127.0.0.1:1");
    assert.equal(fallback.backend, "memory");
    assert.equal(fallback.allowed, true);
  });

  test("enforces strict CORS origins, HTTP security headers, and Sentry secret scrubbing", async () => {
    const prevCors = process.env.CORS_ALLOWED_ORIGINS;
    process.env.CORS_ALLOWED_ORIGINS = "https://app.nexus.example";

    try {
      const reqAllowed = new NextRequest("https://app.nexus.example/api/health", {
        headers: { origin: "https://app.nexus.example", "x-forwarded-proto": "https" },
      });
      const resAllowed = applySecurityHeaders(applyCorsHeaders(NextResponse.next(), reqAllowed), reqAllowed);
      assert.equal(resAllowed.headers.get("Access-Control-Allow-Origin"), "https://app.nexus.example");
      assert.equal(resAllowed.headers.get("X-Content-Type-Options"), "nosniff");
      assert.equal(resAllowed.headers.get("X-Frame-Options"), "DENY");
      assert.ok(resAllowed.headers.get("Strict-Transport-Security")?.includes("max-age=31536000"));

      const reqBlocked = new NextRequest("https://app.nexus.example/api/health", {
        headers: { origin: "https://evil.attacker.test" },
      });
      const resBlocked = applyCorsHeaders(NextResponse.next(), reqBlocked);
      assert.equal(resBlocked.headers.get("Access-Control-Allow-Origin"), null);

      // Dynamic Flutter Web / local loopback ports:
      // 1) Allowed in local Docker prod when CORS_ALLOWED_ORIGINS includes localhost
      assert.equal(
        isTrustedOrigin("http://localhost:54321", {
          NODE_ENV: "production",
          CORS_ALLOWED_ORIGINS: "http://localhost:3000,http://localhost:3001",
        } as unknown as NodeJS.ProcessEnv),
        true,
      );
      // 2) Rejected in strict cloud prod without localhost configured
      assert.equal(
        isTrustedOrigin("http://localhost:54321", {
          NODE_ENV: "production",
          CORS_ALLOWED_ORIGINS: "https://app.nexus.example",
        } as unknown as NodeJS.ProcessEnv),
        false,
      );
    } finally {
      if (prevCors === undefined) delete process.env.CORS_ALLOWED_ORIGINS;
      else process.env.CORS_ALLOWED_ORIGINS = prevCors;
    }

    let capturedBody = "";
    const sentryMock = http.createServer((req, res) => {
      req.on("data", (d) => {
        capturedBody += d.toString("utf8");
      });
      req.on("end", () => {
        res.statusCode = 200;
        res.end('{"id":"ok"}');
      });
    });
    await new Promise<void>((resolve) => sentryMock.listen(0, "127.0.0.1", resolve));
    const addr = sentryMock.address() as net.AddressInfo;
    const prevDsn = process.env.SENTRY_DSN;
    process.env.SENTRY_DSN = `http://testkey@127.0.0.1:${addr.port}/42`;

    try {
      const cap = await captureServerError(
        new Error("Upstream failed with Bearer supersecrettoken and nx_live_abcdef123"),
        { source: "deploy-test", extra: { apiKey: "top-secret" } },
      );
      assert.equal(cap.forwarded, true);
      assert.equal(capturedBody.includes("supersecrettoken"), false);
      assert.equal(capturedBody.includes("nx_live_abcdef123"), false);
      assert.equal(capturedBody.includes("top-secret"), false);
      assert.equal(capturedBody.includes("[REDACTED]"), true);
    } finally {
      if (prevDsn === undefined) delete process.env.SENTRY_DSN;
      else process.env.SENTRY_DSN = prevDsn;
      sentryMock.close();
    }
  });

  test("serves live health probes and token-protected Prometheus metrics", async () => {
    const [{ GET: healthGet }, { GET: metricsGet }] = await Promise.all([
      import("../../apps/web/app/api/health/route"),
      import("../../apps/web/app/api/metrics/route"),
    ]);

    const liveReq = new NextRequest("http://localhost:3000/api/health?probe=live");
    const liveRes = await healthGet(liveReq);
    assert.equal(liveRes.status, 200);
    const liveJson = (await liveRes.json()) as { status: string; success: boolean };
    assert.equal(liveJson.success, true);
    assert.equal(liveJson.status, "alive");

    const prevToken = process.env.METRICS_SCRAPE_TOKEN;
    process.env.METRICS_SCRAPE_TOKEN = "prom-secret-token-123";
    try {
      const unauthMetrics = await metricsGet(new NextRequest("http://localhost:3000/api/metrics"));
      assert.equal(unauthMetrics.status, 401);

      const authMetrics = await metricsGet(
        new NextRequest("http://localhost:3000/api/metrics", {
          headers: { Authorization: "Bearer prom-secret-token-123" },
        }),
      );
      assert.equal(authMetrics.status, 200);
      const text = await authMetrics.text();
      assert.ok(text.includes("nexus_up 1"));
      assert.ok(text.includes("nexus_ai_jobs_pending"));
    } finally {
      if (prevToken === undefined) delete process.env.METRICS_SCRAPE_TOKEN;
      else process.env.METRICS_SCRAPE_TOKEN = prevToken;
    }
  });
});
