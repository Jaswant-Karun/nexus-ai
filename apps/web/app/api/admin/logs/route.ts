import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { sanitizeForAdminOutput } from "@/lib/admin-service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const url = req.nextUrl;
  const search = (url.searchParams.get("search") ?? "").trim();
  const eventPrefix = (url.searchParams.get("event") ?? "").trim();
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 100), 1), 300);
  const format = (url.searchParams.get("format") ?? "json").toLowerCase();

  const where: Record<string, unknown> =
    auth.user.role === "SYSTEM"
      ? {}
      : { OR: [{ organizationId: auth.user.orgId }, { organizationId: null }] };

  if (eventPrefix) {
    where.event = { startsWith: eventPrefix };
  }
  if (search) {
    where.AND = [
      {
        OR: [
          { event: { contains: search, mode: "insensitive" } },
          { email: { contains: search, mode: "insensitive" } },
          { ipAddress: { contains: search, mode: "insensitive" } },
        ],
      },
    ];
  }

  const logs = await prisma.securityAuditLog.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      userId: true,
      organizationId: true,
      email: true,
      event: true,
      ipAddress: true,
      userAgent: true,
      metadata: true,
      createdAt: true,
      user: { select: { name: true, role: true } },
    },
  });

  const safeLogs = logs.map((l) => ({
    id: l.id,
    userId: l.userId,
    actorName: l.user?.name ?? l.email ?? "System",
    actorRole: l.user?.role ?? "SYSTEM",
    email: l.email,
    event: l.event,
    ipAddress: l.ipAddress ?? "unknown",
    userAgent: l.userAgent ?? "",
    metadata: sanitizeForAdminOutput(l.metadata),
    createdAt: l.createdAt.toISOString(),
  }));

  if (format === "csv") {
    const rows = [
      "Timestamp,Event,Actor,Email,Role,IPAddress,Metadata",
      ...safeLogs.map((l) =>
        [
          l.createdAt,
          `"${l.event.replace(/"/g, '""')}"`,
          `"${l.actorName.replace(/"/g, '""')}"`,
          `"${(l.email ?? "").replace(/"/g, '""')}"`,
          l.actorRole,
          `"${l.ipAddress.replace(/"/g, '""')}"`,
          `"${JSON.stringify(l.metadata ?? {}).replace(/"/g, '""')}"`,
        ].join(","),
      ),
    ];
    return new NextResponse(rows.join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="nexus-audit-logs.csv"',
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.json(
    { success: true, data: safeLogs },
    { headers: { "Cache-Control": "no-store" } },
  );
}
