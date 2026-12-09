import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 120;

const ALLOWED_ACTIONS = new Set(["plan", "execute", "report"]);
const API_BASE =
  process.env.API_BASE_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://127.0.0.1:8000";

type Params = { params: Promise<{ action: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  const user = await getCurrentUser(req);
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required. Please sign in to run orchestration." },
      { status: 401 },
    );
  }

  const { action } = await params;
  if (!ALLOWED_ACTIONS.has(action)) {
    return NextResponse.json(
      { error: `Unsupported orchestration action: ${action}` },
      { status: 400 },
    );
  }

  let body: { problem?: unknown; context?: unknown; request_id?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const problem = typeof body.problem === "string" ? body.problem.trim() : "";
  if (problem.length < 10 || problem.length > 4000) {
    return NextResponse.json(
      { error: "Problem description must be between 10 and 4000 characters." },
      { status: 400 },
    );
  }

  const context =
    typeof body.context === "string" && body.context.trim()
      ? body.context.trim().slice(0, 4000)
      : undefined;

  try {
    const upstream = await fetch(`${API_BASE.replace(/\/$/, "")}/v1/orchestration/${action}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-User-Id": user.sub,
        "X-Org-Id": user.orgId,
      },
      body: JSON.stringify({
        problem,
        ...(context ? { context } : {}),
        ...(typeof body.request_id === "string" ? { request_id: body.request_id } : {}),
      }),
      signal: AbortSignal.timeout(90_000),
    });

    const data = await upstream.json().catch(() => null);
    if (!upstream.ok) {
      const detail =
        (data && (data.detail || data.error)) ||
        `Orchestration backend returned HTTP ${upstream.status}.`;
      return NextResponse.json({ error: String(detail) }, { status: upstream.status });
    }

    return NextResponse.json(data, { status: 200 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("Timeout") || msg.includes("abort")) {
      return NextResponse.json(
        { error: "Orchestration timed out. Please retry." },
        { status: 504 },
      );
    }
    return NextResponse.json(
      {
        error: "Core orchestration service is offline. Start nexus-api on port 8000.",
        detail: msg,
      },
      { status: 503 },
    );
  }
}
