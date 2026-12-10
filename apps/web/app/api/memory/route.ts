export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import {
  createMemoryEntry,
  deleteMemoryEntry,
  getOrCreateMemoryPolicy,
  listMemoriesForUser,
  MemoryAccessError,
  purgeMemoriesForUser,
  updateMemoryEntry,
} from "@/lib/memory-service";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const sp = req.nextUrl.searchParams;
  const scope = sp.get("scope");
  const projectId = sp.get("projectId");
  const conversationId = sp.get("conversationId");
  const query = sp.get("q");
  const includeUnapproved = sp.get("includeUnapproved") !== "false";

  try {
    const [memories, policy] = await Promise.all([
      listMemoriesForUser({
        userId: auth.user.sub,
        organizationId: auth.user.orgId,
        scope,
        projectId,
        conversationId,
        includeUnapproved,
        query,
      }),
      getOrCreateMemoryPolicy(auth.user.sub, auth.user.orgId),
    ]);

    return NextResponse.json({ success: true, data: memories, policy });
  } catch (err) {
    if (err instanceof MemoryAccessError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[memory GET]", err);
    return NextResponse.json({ success: false, error: "Failed to load memories" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      content?: string;
      scope?: string;
      key?: string;
      importance?: number;
      conversationId?: string;
      projectId?: string;
      approved?: boolean;
      enabled?: boolean;
      ttlHours?: number;
      metadata?: Record<string, unknown>;
      isSuggested?: boolean;
    };

    const content = body.content?.trim();
    if (!content) {
      return NextResponse.json({ success: false, error: "content is required" }, { status: 400 });
    }

    const created = await createMemoryEntry({
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
      content,
      scope: body.scope,
      key: body.key,
      importance: body.importance,
      conversationId: body.conversationId,
      projectId: body.projectId,
      approved: body.approved,
      enabled: body.enabled,
      ttlHours: body.ttlHours,
      metadata: body.metadata,
      isSuggested: body.isSuggested,
    });

    return NextResponse.json({ success: true, data: created }, { status: 201 });
  } catch (err) {
    if (err instanceof MemoryAccessError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[memory POST]", err);
    return NextResponse.json({ success: false, error: "Failed to store memory" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      id?: string;
      content?: string;
      importance?: number;
      approved?: boolean;
      enabled?: boolean;
      key?: string | null;
      ttlHours?: number | null;
    };

    if (!body.id) {
      return NextResponse.json({ success: false, error: "id is required" }, { status: 400 });
    }

    const updated = await updateMemoryEntry({
      id: body.id,
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
      content: body.content,
      importance: body.importance,
      approved: body.approved,
      enabled: body.enabled,
      key: body.key,
      ttlHours: body.ttlHours,
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    if (err instanceof MemoryAccessError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[memory PATCH]", err);
    return NextResponse.json({ success: false, error: "Failed to update memory" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const id = req.nextUrl.searchParams.get("id");
    const scope = req.nextUrl.searchParams.get("scope");
    const projectId = req.nextUrl.searchParams.get("projectId");

    if (id) {
      await deleteMemoryEntry({
        id,
        userId: auth.user.sub,
        organizationId: auth.user.orgId,
      });
      return NextResponse.json({ success: true, deleted: true });
    }

    const cleared = await purgeMemoriesForUser({
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
      scope,
      projectId,
    });
    return NextResponse.json({ success: true, cleared });
  } catch (err) {
    if (err instanceof MemoryAccessError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[memory DELETE]", err);
    return NextResponse.json({ success: false, error: "Failed to delete memory" }, { status: 500 });
  }
}
