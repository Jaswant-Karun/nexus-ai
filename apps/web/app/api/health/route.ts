import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getProviders } from "@/lib/ai/config";
import { getServiceUrls, resolveRequestId } from "@/lib/backend-client";
import { pingRedis } from "@/lib/redis";
import { validateProductionEnvironment } from "@/lib/env-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function probeService(
  url: string,
  headers?: Record<string, string>,
): Promise<{ status: "ready" | "degraded"; latencyMs: number; httpStatus?: number }> {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(2500),
      cache: "no-store",
    });
    return {
      status: res.ok ? "ready" : "degraded",
      httpStatus: res.status,
      latencyMs: Date.now() - started,
    };
  } catch {
    return {
      status: "degraded",
      latencyMs: Date.now() - started,
    };
  }
}

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  const probeMode = req.nextUrl.searchParams.get("probe");

  // Fast liveness probe for container orchestrators (Kubernetes / Render / Docker)
  if (probeMode === "live") {
    return NextResponse.json(
      {
        success: true,
        status: "alive",
        service: "nexus-web",
        request_id: requestId,
        timestamp: new Date().toISOString(),
      },
      { status: 200, headers: { "X-Request-Id": requestId } },
    );
  }

  const urls = getServiceUrls();
  const qdrantUrl = (process.env.QDRANT_URL ?? "http://127.0.0.1:6333").replace(/\/$/, "");
  const qdrantKey = (process.env.QDRANT_API_KEY ?? "").trim();
  const qdrantHeaders = qdrantKey ? { "api-key": qdrantKey } : undefined;

  const dbStart = Date.now();
  let database: { status: "ready" | "degraded"; latencyMs: number; error?: string };

  try {
    await prisma.$queryRaw`SELECT 1`;
    database = { status: "ready", latencyMs: Date.now() - dbStart };
  } catch (err) {
    database = {
      status: "degraded",
      latencyMs: Date.now() - dbStart,
      error: err instanceof Error ? err.message : "Database unreachable",
    };
  }

  const [redis, qdrant, coreApi, aiService, gateway] = await Promise.all([
    pingRedis(),
    probeService(`${qdrantUrl}/readyz`, qdrantHeaders),
    probeService(`${urls.coreApi}/v1/health/ready`),
    probeService(`${urls.aiService}/health`),
    probeService(`${urls.gateway}/health?probe=live`),
  ]);

  const providers = getProviders()
    .filter((provider) => provider.available)
    .map((provider) => provider.id);
  const envReport = validateProductionEnvironment();

  const isHealthy = database.status === "ready";
  const allBackendReady =
    coreApi.status === "ready" &&
    aiService.status === "ready" &&
    (redis.status === "ready" || redis.status === "unconfigured");

  return NextResponse.json(
    {
      success: isHealthy,
      status: isHealthy && allBackendReady ? "ok" : isHealthy ? "degraded" : "unhealthy",
      service: "nexus-web",
      request_id: requestId,
      timestamp: new Date().toISOString(),
      dependencies: {
        database,
        redis,
        qdrant,
        coreApi,
        aiService,
        gateway,
      },
      providersConfigured: providers,
      environment: {
        mode: envReport.environment,
        configValid: envReport.valid,
        warningCount: envReport.warnings.length,
        checks: envReport.checks,
      },
    },
    {
      status: isHealthy ? 200 : 503,
      headers: { "X-Request-Id": requestId },
    },
  );
}
