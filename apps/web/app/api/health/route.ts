import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getProviders } from "@/lib/ai/config";
import { getServiceUrls, resolveRequestId } from "@/lib/backend-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function probeService(url: string): Promise<{ status: "ready" | "degraded"; latencyMs: number; httpStatus?: number }> {
  const started = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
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
  const urls = getServiceUrls();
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

  const [coreApi, aiService, gateway] = await Promise.all([
    probeService(`${urls.coreApi}/v1/health/ready`),
    probeService(`${urls.aiService}/health`),
    probeService(`${urls.gateway}/health`),
  ]);

  const providers = getProviders()
    .filter((provider) => provider.available)
    .map((provider) => provider.id);
  const isHealthy = database.status === "ready";
  const allBackendReady = coreApi.status === "ready" && aiService.status === "ready";

  return NextResponse.json(
    {
      success: isHealthy,
      status: isHealthy && allBackendReady ? "ok" : isHealthy ? "degraded" : "unhealthy",
      service: "nexus-web",
      request_id: requestId,
      timestamp: new Date().toISOString(),
      dependencies: {
        database,
        coreApi,
        aiService,
        gateway,
      },
      providersConfigured: providers,
    },
    {
      status: isHealthy ? 200 : 503,
      headers: { "X-Request-Id": requestId },
    },
  );
}
