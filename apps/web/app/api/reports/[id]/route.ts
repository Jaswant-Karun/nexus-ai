export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import {
  normalizeSections,
  recordProjectActivity,
  requireReportAccess,
  sectionsToMarkdown,
} from "@/lib/project-report-service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const access = await requireReportAccess(id, auth.user, "VIEW");
    if (!access.ok) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }

    const full = await prisma.report.findUnique({
      where: { id },
      include: {
        author: { select: { id: true, name: true, email: true } },
        project: { select: { id: true, name: true } },
        versions: {
          orderBy: { version: "desc" },
          include: { createdBy: { select: { name: true, email: true } } },
        },
        shares: {
          where: { revokedAt: null },
          orderBy: { createdAt: "desc" },
          include: {
            sharedWithUser: { select: { id: true, name: true, email: true } },
          },
        },
      },
    });

    if (!full) {
      return NextResponse.json({ success: false, error: "Report not found" }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      data: {
        ...full,
        authorName: full.author.name || full.author.email,
        projectName: full.project?.name ?? null,
        myAccessLevel: access.accessLevel,
        shares: access.accessLevel === "OWNER" ? full.shares : [],
      },
    });
  } catch (err) {
    console.error("[reports/[id] GET]", err);
    return NextResponse.json({ success: false, error: "Failed to load report" }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const access = await requireReportAccess(id, auth.user, "EDIT");
    if (!access.ok) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }

    const body = (await req.json()) as {
      title?: string;
      type?: string;
      status?: string;
      summary?: string;
      contentMarkdown?: string;
      sections?: unknown[];
      tags?: string[];
      changelog?: string;
    };

    const existing = access.report;
    const nextTitle = body.title?.trim() || existing.title;
    const nextSummary = body.summary !== undefined ? body.summary.trim() : existing.summary;
    const nextSections =
      body.sections !== undefined ? normalizeSections(body.sections) : existing.sections;
    const nextMarkdown =
      body.contentMarkdown !== undefined
        ? body.contentMarkdown
        : body.sections !== undefined || body.summary !== undefined || body.title !== undefined
          ? sectionsToMarkdown(nextTitle, nextSummary, normalizeSections(nextSections))
          : existing.contentMarkdown;

    const nextStatus =
      body.status && ["DRAFT", "PUBLISHED", "VERIFIED", "ARCHIVED"].includes(body.status.toUpperCase())
        ? (body.status.toUpperCase() as "DRAFT" | "PUBLISHED" | "VERIFIED" | "ARCHIVED")
        : existing.status;

    const nextVersion = existing.version + 1;

    const updated = await prisma.$transaction(async (tx) => {
      const rep = await tx.report.update({
        where: { id },
        data: {
          title: nextTitle,
          type: body.type?.trim() || existing.type,
          status: nextStatus,
          archivedAt: nextStatus === "ARCHIVED" ? existing.archivedAt ?? new Date() : null,
          summary: nextSummary,
          contentMarkdown: nextMarkdown,
          sections: (nextSections ?? undefined) as never,
          tags: Array.isArray(body.tags)
            ? body.tags.map((t) => String(t).trim()).filter(Boolean)
            : existing.tags,
          version: nextVersion,
        },
      });

      await tx.reportVersion.create({
        data: {
          reportId: id,
          version: nextVersion,
          title: rep.title,
          summary: rep.summary,
          contentMarkdown: rep.contentMarkdown,
          sections: (rep.sections ?? undefined) as never,
          changelog: body.changelog?.trim() || `Edited by ${auth.user.name || auth.user.email}`,
          createdById: auth.user.sub,
        },
      });

      return rep;
    });

    if (updated.projectId) {
      await recordProjectActivity({
        projectId: updated.projectId,
        organizationId: updated.organizationId,
        actorId: auth.user.sub,
        actorName: auth.user.name || auth.user.email,
        action: "report.updated",
        targetType: "report",
        targetId: updated.id,
        summary: `Saved v${updated.version} of report "${updated.title}" (${updated.status}).`,
      });
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    console.error("[reports/[id] PATCH]", err);
    return NextResponse.json({ success: false, error: "Failed to update report" }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const access = await requireReportAccess(id, auth.user, "OWNER");
    if (!access.ok) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }

    await prisma.report.delete({ where: { id } });
    return NextResponse.json({ success: true, deleted: true });
  } catch (err) {
    console.error("[reports/[id] DELETE]", err);
    return NextResponse.json({ success: false, error: "Failed to delete report" }, { status: 500 });
  }
}
