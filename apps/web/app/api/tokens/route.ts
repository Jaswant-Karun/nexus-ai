import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateOpaqueToken, hashToken } from "@/lib/auth";
import { requireAuth } from "@/lib/rbac";
import { getClientContext } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/audit";

function formatTokenView(t: {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: t.id,
    name: t.name,
    prefix: t.prefix,
    scope: t.scopes.join(", "),
    scopes: t.scopes,
    expiresAt: t.expiresAt?.toISOString() ?? null,
    lastUsed: t.lastUsedAt ? t.lastUsedAt.toISOString() : "Never",
    lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
    revokedAt: t.revokedAt?.toISOString() ?? null,
    created: t.createdAt.toISOString(),
    createdAt: t.createdAt.toISOString(),
  };
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const records = await prisma.apiToken.findMany({
    where: {
      organizationId: auth.user.orgId,
      ...(auth.user.role.toUpperCase() === "ADMIN" ? {} : { userId: auth.user.sub }),
      revokedAt: null,
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      prefix: true,
      scopes: true,
      expiresAt: true,
      lastUsedAt: true,
      revokedAt: true,
      createdAt: true,
    },
  });

  return NextResponse.json({
    success: true,
    tokens: records.map(formatTokenView),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const { ipAddress, userAgent } = getClientContext(req);
  try {
    const body = (await req.json().catch(() => null)) as {
      name?: string;
      scope?: string;
      scopes?: string[];
      expiresInDays?: number;
    } | null;

    const name = body?.name?.trim() || "";
    if (!name || name.length > 100) {
      return NextResponse.json(
        { success: false, error: "Token name is required (1-100 characters)." },
        { status: 400 },
      );
    }

    const scopes = Array.isArray(body?.scopes) && body.scopes.length > 0
      ? body.scopes.map((s) => String(s).trim()).filter(Boolean)
      : [body?.scope?.trim() || "agents:run"];

    const expiresInDays =
      typeof body?.expiresInDays === "number" && body.expiresInDays > 0
        ? Math.min(body.expiresInDays, 365)
        : 90;

    const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);
    const rawSecret = generateOpaqueToken("nx_live_", 24);
    const prefix = `${rawSecret.slice(0, 12)}****************`;
    const tokenHash = hashToken(rawSecret);

    const created = await prisma.apiToken.create({
      data: {
        name,
        prefix,
        tokenHash,
        scopes,
        userId: auth.user.sub,
        organizationId: auth.user.orgId,
        expiresAt,
      },
    });

    await logSecurityEvent({
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
      email: auth.user.email,
      event: "API_TOKEN_CREATED",
      ipAddress,
      userAgent,
      metadata: { tokenId: created.id, scopes, expiresAt: expiresAt.toISOString() },
    });

    // Return raw secret ONCE; it is never stored in plaintext or returned again.
    return NextResponse.json(
      {
        success: true,
        token: {
          ...formatTokenView(created),
          secret: rawSecret,
        },
        message: "API token generated. Copy the secret now; it will not be shown again.",
      },
      { status: 201 },
    );
  } catch (err) {
    console.error("[tokens POST]", err);
    return NextResponse.json({ success: false, error: "Failed to generate token" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const { ipAddress, userAgent } = getClientContext(req);
  const id = req.nextUrl.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ success: false, error: "Token ID required" }, { status: 400 });
  }

  const result = await prisma.apiToken.updateMany({
    where: {
      id,
      organizationId: auth.user.orgId,
      ...(auth.user.role.toUpperCase() === "ADMIN" ? {} : { userId: auth.user.sub }),
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });

  if (result.count === 0) {
    return NextResponse.json({ success: false, error: "Token not found" }, { status: 404 });
  }

  await logSecurityEvent({
    userId: auth.user.sub,
    organizationId: auth.user.orgId,
    email: auth.user.email,
    event: "API_TOKEN_REVOKED",
    ipAddress,
    userAgent,
    metadata: { tokenId: id },
  });

  return NextResponse.json({ success: true, message: "Token revoked successfully" });
}
