export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import {
  getOrCreateMemoryPolicy,
  MemoryAccessError,
  purgeMemoriesForUser,
  updateMemoryPolicy,
} from "@/lib/memory-service";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const policy = await getOrCreateMemoryPolicy(auth.user.sub, auth.user.orgId);
    return NextResponse.json({ success: true, data: policy });
  } catch (err) {
    console.error("[memory/policy GET]", err);
    return NextResponse.json({ success: false, error: "Failed to load memory policy" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      memoryEnabled?: boolean;
      autoApproveLongTerm?: boolean;
      shortTermTtlHours?: number;
      workingTtlHours?: number;
      longTermRetentionDays?: number;
      agentContextRetentionDays?: number;
      projectRetentionDays?: number;
      semanticSearchEnabled?: boolean;
    };

    const updated = await updateMemoryPolicy(auth.user.sub, auth.user.orgId, body);
    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    console.error("[memory/policy PUT]", err);
    return NextResponse.json({ success: false, error: "Failed to update memory policy" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json().catch(() => ({}))) as {
      action?: string;
      scope?: string;
      projectId?: string;
    };

    const cleared = await purgeMemoriesForUser({
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
      scope: body.scope ?? null,
      projectId: body.projectId ?? null,
    });

    return NextResponse.json({ success: true, cleared });
  } catch (err) {
    if (err instanceof MemoryAccessError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[memory/policy POST]", err);
    return NextResponse.json({ success: false, error: "Failed to purge memories" }, { status: 500 });
  }
}
