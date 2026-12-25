import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/lib/generated/prisma/client";
import { requireAuth } from "@/lib/rbac";
import {
  DEFAULT_CLUSTER_SETTINGS,
  getOrSeedPlatformSetting,
  type ClusterSettingsValue,
} from "@/lib/admin-service";
import { logSecurityEvent } from "@/lib/audit";
import { getClientContext } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const settings = await getOrSeedPlatformSetting<ClusterSettingsValue>(
    "cluster_settings",
    "general",
    DEFAULT_CLUSTER_SETTINGS,
  );

  return NextResponse.json({ success: true, data: settings }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;
  const { ipAddress, userAgent } = getClientContext(req);

  const body = (await req.json().catch(() => null)) as Partial<ClusterSettingsValue> | null;
  if (!body) {
    return NextResponse.json({ success: false, error: "Invalid JSON payload" }, { status: 400 });
  }

  const current = await getOrSeedPlatformSetting<ClusterSettingsValue>(
    "cluster_settings",
    "general",
    DEFAULT_CLUSTER_SETTINGS,
  );

  const next: ClusterSettingsValue = {
    maintenanceMode:
      typeof body.maintenanceMode === "boolean" ? body.maintenanceMode : current.maintenanceMode,
    globalRateLimitPerMin:
      typeof body.globalRateLimitPerMin === "number" && Number.isFinite(body.globalRateLimitPerMin)
        ? Math.min(20_000, Math.max(100, Math.round(body.globalRateLimitPerMin)))
        : current.globalRateLimitPerMin,
    maxUploadSizeMb:
      typeof body.maxUploadSizeMb === "number" && Number.isFinite(body.maxUploadSizeMb)
        ? Math.min(500, Math.max(1, Math.round(body.maxUploadSizeMb)))
        : current.maxUploadSizeMb,
    sessionTtlMinutes:
      typeof body.sessionTtlMinutes === "number" && Number.isFinite(body.sessionTtlMinutes)
        ? Math.min(43_200, Math.max(15, Math.round(body.sessionTtlMinutes)))
        : current.sessionTtlMinutes,
    auditRetentionDays:
      typeof body.auditRetentionDays === "number" && Number.isFinite(body.auditRetentionDays)
        ? Math.min(3_650, Math.max(7, Math.round(body.auditRetentionDays)))
        : current.auditRetentionDays,
    requireEmailVerification:
      typeof body.requireEmailVerification === "boolean"
        ? body.requireEmailVerification
        : current.requireEmailVerification,
    enforce2faForAdmins:
      typeof body.enforce2faForAdmins === "boolean"
        ? body.enforce2faForAdmins
        : current.enforce2faForAdmins,
  };

  await prisma.adminPlatformSetting.upsert({
    where: { key: "cluster_settings" },
    create: {
      key: "cluster_settings",
      category: "general",
      value: next as unknown as Prisma.InputJsonValue,
      updatedById: auth.user.sub,
    },
    update: {
      value: next as unknown as Prisma.InputJsonValue,
      updatedById: auth.user.sub,
    },
  });

  await logSecurityEvent({
    userId: auth.user.sub,
    organizationId: auth.user.orgId,
    email: auth.user.email,
    event: "admin.settings_updated",
    ipAddress,
    userAgent,
    metadata: next as unknown as Record<string, unknown>,
  });

  return NextResponse.json({ success: true, data: next });
}
