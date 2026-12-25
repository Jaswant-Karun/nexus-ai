import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { ensureAdminPromptsSeeded } from "@/lib/admin-service";
import { logSecurityEvent } from "@/lib/audit";
import { getClientContext } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ALLOWED_SCOPES = new Set(["GLOBAL", "AGENT", "WORKFLOW", "RAG"]);
const ALLOWED_CATEGORIES = new Set(["SAFETY", "SYSTEM", "GUARDRAIL", "DOMAIN"]);
const ALLOWED_ENFORCEMENT = new Set(["ADVISORY", "STRICT"]);

function toSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || `prompt-${Date.now().toString(36)}`
  );
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const prompts = await ensureAdminPromptsSeeded(auth.user.orgId);
  const scopeFilter = (req.nextUrl.searchParams.get("scope") ?? "").trim().toUpperCase();
  const search = (req.nextUrl.searchParams.get("search") ?? "").trim().toLowerCase();

  const filtered = prompts.filter((p) => {
    if (scopeFilter && scopeFilter !== "ALL" && p.scope !== scopeFilter) return false;
    if (
      search &&
      !p.name.toLowerCase().includes(search) &&
      !p.content.toLowerCase().includes(search)
    ) {
      return false;
    }
    return true;
  });

  return NextResponse.json({ success: true, data: filtered }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;
  const { ipAddress, userAgent } = getClientContext(req);

  const body = (await req.json().catch(() => null)) as {
    name?: string;
    scope?: string;
    category?: string;
    enforcement?: string;
    content?: string;
    enabled?: boolean;
  } | null;

  const name = body?.name?.trim() ?? "";
  const content = body?.content?.trim() ?? "";
  if (name.length < 2 || content.length < 8) {
    return NextResponse.json(
      { success: false, error: "Prompt name (min 2 chars) and content (min 8 chars) are required." },
      { status: 400 },
    );
  }

  const scope = ALLOWED_SCOPES.has((body?.scope ?? "").toUpperCase())
    ? (body!.scope!.toUpperCase())
    : "GLOBAL";
  const category = ALLOWED_CATEGORIES.has((body?.category ?? "").toUpperCase())
    ? (body!.category!.toUpperCase())
    : "SYSTEM";
  const enforcement = ALLOWED_ENFORCEMENT.has((body?.enforcement ?? "").toUpperCase())
    ? (body!.enforcement!.toUpperCase())
    : "ADVISORY";

  const created = await prisma.adminPrompt.create({
    data: {
      organizationId: auth.user.orgId,
      slug: `${toSlug(name)}-${Date.now().toString(36)}`,
      name: name.slice(0, 120),
      scope,
      category,
      enforcement,
      content: content.slice(0, 10_000),
      enabled: body?.enabled !== false,
      version: 1,
      updatedById: auth.user.sub,
    },
  });

  await logSecurityEvent({
    userId: auth.user.sub,
    organizationId: auth.user.orgId,
    email: auth.user.email,
    event: "admin.prompt_created",
    ipAddress,
    userAgent,
    metadata: { promptId: created.id, name: created.name, scope: created.scope },
  });

  return NextResponse.json({ success: true, data: created }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;
  const { ipAddress, userAgent } = getClientContext(req);

  const body = (await req.json().catch(() => null)) as {
    id?: string;
    name?: string;
    scope?: string;
    category?: string;
    enforcement?: string;
    content?: string;
    enabled?: boolean;
  } | null;

  const id = body?.id?.trim();
  if (!id) {
    return NextResponse.json({ success: false, error: "Prompt id is required" }, { status: 400 });
  }

  const existing = await prisma.adminPrompt.findFirst({
    where: { id, organizationId: auth.user.orgId },
  });
  if (!existing) {
    return NextResponse.json({ success: false, error: "Prompt not found" }, { status: 404 });
  }

  const contentChanged =
    typeof body?.content === "string" &&
    body.content.trim().length >= 8 &&
    body.content.trim() !== existing.content;

  const updated = await prisma.adminPrompt.update({
    where: { id: existing.id },
    data: {
      ...(typeof body?.name === "string" && body.name.trim() ? { name: body.name.trim().slice(0, 120) } : {}),
      ...(body?.scope && ALLOWED_SCOPES.has(body.scope.toUpperCase()) ? { scope: body.scope.toUpperCase() } : {}),
      ...(body?.category && ALLOWED_CATEGORIES.has(body.category.toUpperCase()) ? { category: body.category.toUpperCase() } : {}),
      ...(body?.enforcement && ALLOWED_ENFORCEMENT.has(body.enforcement.toUpperCase()) ? { enforcement: body.enforcement.toUpperCase() } : {}),
      ...(contentChanged ? { content: body!.content!.trim().slice(0, 10_000), version: existing.version + 1 } : {}),
      ...(typeof body?.enabled === "boolean" ? { enabled: body.enabled } : {}),
      updatedById: auth.user.sub,
    },
  });

  await logSecurityEvent({
    userId: auth.user.sub,
    organizationId: auth.user.orgId,
    email: auth.user.email,
    event: "admin.prompt_updated",
    ipAddress,
    userAgent,
    metadata: { promptId: updated.id, enabled: updated.enabled, version: updated.version },
  });

  return NextResponse.json({ success: true, data: updated });
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;
  const { ipAddress, userAgent } = getClientContext(req);

  const id = (req.nextUrl.searchParams.get("id") ?? "").trim();
  if (!id) {
    return NextResponse.json({ success: false, error: "id query param required" }, { status: 400 });
  }

  const deleted = await prisma.adminPrompt.deleteMany({
    where: { id, organizationId: auth.user.orgId },
  });
  if (deleted.count === 0) {
    return NextResponse.json({ success: false, error: "Prompt not found" }, { status: 404 });
  }

  await logSecurityEvent({
    userId: auth.user.sub,
    organizationId: auth.user.orgId,
    email: auth.user.email,
    event: "admin.prompt_deleted",
    ipAddress,
    userAgent,
    metadata: { promptId: id },
  });

  return NextResponse.json({ success: true });
}
