import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getProviders } from "@/lib/ai/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const API_BASE =
  process.env.API_BASE_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://127.0.0.1:8000";

const AI_BASE = process.env.AI_SERVICE_URL ?? "http://127.0.0.1:8001";

async function probeService(url: string): Promise<{ status: "ready" | "degraded"; latencyMs: number }> {
  const started = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    return {
      status: res.ok ? "ready" : "degraded",
      latencyMs: Date.now() - started,
    };
  } catch {
    return {
      status: "degraded",
      latencyMs: Date.now() - started,
    };
  }
}

export async function GET() {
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

  const [coreApi, aiService] = await Promise.all([
    probeService(`${API_BASE.replace(/\/$/, "")}/v1/health/ready`),
    probeService(`${AI_BASE.replace(/\/$/, "")}/health`),
  ]);

  const providers = getProviders()
    .filter((provider) => provider.available)
    .map((provider) => provider.id);
  const isHealthy = database.status === "ready";

  return NextResponse.json(
    {
      success: isHealthy,
      status: isHealthy && coreApi.status === "ready" ? "ok" : isHealthy ? "degraded" : "unhealthy",
      service: "nexus-web",
      timestamp: new Date().toISOString(),
      dependencies: {
        database,
        coreApi,
        aiService,
      },
      providersConfigured: providers,
    },
    { status: isHealthy ? 200 : 503 },
  );
}
