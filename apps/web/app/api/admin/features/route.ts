import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { ensureFeatureFlagsSeeded } from "@/lib/admin-service";
import { logSecurityEvent } from "@/lib/audit";
import { getClientContext } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const flags = await ensureFeatureFlagsSeeded(auth.user.orgId);
  return NextResponse.json({ success: true, data: flags }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;
  const { ipAddress, userAgent } = getClientContext(req);

  const body = (await req.json().catch(() => null)) as {
    id?: string;
    key?: string;
    enabled?: boolean;
    rolloutPct?: number;
  } | null;

  await ensureFeatureFlagsSeeded(auth.user.orgId);

  const existing = await prisma.featureFlag.findFirst({
    where: {
      organizationId: auth.user.orgId,
      ...(body?.id ? { id: body.id } : body?.key ? { key: body.key } : {}),
    },
  });

  if (!existing || (!body?.id && !body?.key)) {
    return NextResponse.json({ success: false, error: "Feature flag not found" }, { status: 404 });
  }

  const nextEnabled = typeof body.enabled === "boolean" ? body.enabled : !existing.enabled;
  const nextRollout =
    typeof body.rolloutPct === "number" && Number.isFinite(body.rolloutPct)
      ? Math.min(100, Math.max(0, Math.round(body.rolloutPct)))
      : existing.rolloutPct;

  const updated = await prisma.featureFlag.update({
    where: { id: existing.id },
    data: {
      enabled: nextEnabled,
      rolloutPct: nextRollout,
      updatedById: auth.user.sub,
    },
  });

  await logSecurityEvent({
    userId: auth.user.sub,
    organizationId: auth.user.orgId,
    email: auth.user.email,
    event: "admin.feature_flag_updated",
    ipAddress,
    userAgent,
    metadata: { key: updated.key, enabled: updated.enabled, rolloutPct: updated.rolloutPct },
  });

  return NextResponse.json({ success: true, data: updated });
}
