import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/lib/generated/prisma/client";
import { requireAuth } from "@/lib/rbac";
import {
  ALL_PLATFORM_PERMISSIONS,
  DEFAULT_RBAC_MATRIX,
  getOrSeedPlatformSetting,
  type RolePermissionSpec,
} from "@/lib/admin-service";
import { logSecurityEvent } from "@/lib/audit";
import { getClientContext } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const [matrix, roleCounts] = await Promise.all([
    getOrSeedPlatformSetting<RolePermissionSpec[]>(
      "rbac_matrix",
      "rbac",
      DEFAULT_RBAC_MATRIX,
    ),
    prisma.user.groupBy({
      by: ["role"],
      where: { organizationId: auth.user.orgId },
      _count: { _all: true },
    }),
  ]);

  const countMap = new Map(roleCounts.map((r) => [r.role, r._count._all]));

  return NextResponse.json(
    {
      success: true,
      data: {
        allPermissions: ALL_PLATFORM_PERMISSIONS,
        roles: matrix.map((spec) => ({
          ...spec,
          userCount: countMap.get(spec.role) ?? 0,
        })),
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function PUT(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;
  const { ipAddress, userAgent } = getClientContext(req);

  const body = (await req.json().catch(() => null)) as {
    role?: string;
    permissions?: string[];
    description?: string;
  } | null;

  const roleName = (body?.role ?? "").trim().toUpperCase();
  if (!["ADMIN", "MEMBER", "GUEST"].includes(roleName)) {
    return NextResponse.json(
      { success: false, error: "Role must be ADMIN, MEMBER, or GUEST (SYSTEM is immutable)." },
      { status: 400 },
    );
  }

  if (!Array.isArray(body?.permissions)) {
    return NextResponse.json({ success: false, error: "permissions array is required" }, { status: 400 });
  }

  const allowedSet = new Set<string>(ALL_PLATFORM_PERMISSIONS);
  const validPerms = Array.from(
    new Set(body.permissions.map((p) => String(p).trim()).filter((p) => allowedSet.has(p))),
  );

  // Guard: ADMIN must always retain admin:access and roles:manage so admins don't lock themselves out
  if (roleName === "ADMIN") {
    if (!validPerms.includes("admin:access")) validPerms.push("admin:access");
    if (!validPerms.includes("roles:manage")) validPerms.push("roles:manage");
  }

  const currentMatrix = await getOrSeedPlatformSetting<RolePermissionSpec[]>(
    "rbac_matrix",
    "rbac",
    DEFAULT_RBAC_MATRIX,
  );

  const nextMatrix = currentMatrix.map((entry) =>
    entry.role === roleName
      ? {
          ...entry,
          permissions: validPerms,
          ...(typeof body?.description === "string" && body.description.trim()
            ? { description: body.description.trim().slice(0, 300) }
            : {}),
        }
      : entry,
  );

  await prisma.adminPlatformSetting.upsert({
    where: { key: "rbac_matrix" },
    create: {
      key: "rbac_matrix",
      category: "rbac",
      value: nextMatrix as unknown as Prisma.InputJsonValue,
      updatedById: auth.user.sub,
    },
    update: {
      value: nextMatrix as unknown as Prisma.InputJsonValue,
      updatedById: auth.user.sub,
    },
  });

  await logSecurityEvent({
    userId: auth.user.sub,
    organizationId: auth.user.orgId,
    email: auth.user.email,
    event: "admin.rbac_updated",
    ipAddress,
    userAgent,
    metadata: { role: roleName, permissionCount: validPerms.length },
  });

  return NextResponse.json({ success: true, data: nextMatrix });
}
