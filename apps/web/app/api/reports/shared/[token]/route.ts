export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const share = await prisma.reportShare.findUnique({
      where: { shareToken: token },
      include: {
        report: {
          include: {
            author: { select: { name: true, email: true } },
            project: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!share || share.revokedAt) {
      return NextResponse.json(
        { success: false, error: "Share link not found or has been revoked" },
        { status: 404 },
      );
    }

    if (share.expiresAt && share.expiresAt <= new Date()) {
      return NextResponse.json(
        { success: false, error: "Share link has expired" },
        { status: 410 },
      );
    }

    const r = share.report;
    return NextResponse.json({
      success: true,
      data: {
        id: r.id,
        title: r.title,
        type: r.type,
        status: r.status,
        summary: r.summary,
        contentMarkdown: r.contentMarkdown,
        sections: r.sections,
        tags: r.tags,
        version: r.version,
        authorName: r.author.name || r.author.email,
        projectName: r.project?.name ?? null,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
        accessLevel: share.accessLevel,
        shareToken: token,
      },
    });
  } catch (err) {
    console.error("[reports/shared/[token] GET]", err);
    return NextResponse.json({ success: false, error: "Failed to resolve shared report" }, { status: 500 });
  }
}
