export const dynamic = "force-dynamic";
export const maxDuration = 60;

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import {
  fetchAwseExecutionFromUpstream,
  normalizeSections,
  recordProjectActivity,
  requireProjectAccess,
  sectionsToMarkdown,
  synthesizeReportContent,
  type AwseExecutionPayload,
} from "@/lib/project-report-service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const sp = req.nextUrl.searchParams;
    const q = sp.get("q")?.trim() ?? "";
    const typeFilter = sp.get("type")?.trim() ?? "";
    const statusFilter = sp.get("status")?.trim() ?? "";
    const projectId = sp.get("projectId")?.trim() ?? "";
    const archivedParam = (sp.get("archived") ?? "false").toLowerCase();

    const now = new Date();
    const isAdmin = auth.user.role.toUpperCase() === "ADMIN";

    const reports = await prisma.report.findMany({
      where: {
        AND: [
          {
            OR: [
              // Reports inside user's organization that they have visibility to
              {
                organizationId: auth.user.orgId,
                ...(isAdmin
                  ? {}
                  : {
                      OR: [
                        { authorId: auth.user.sub },
                        { projectId: null },
                        {
                          project: {
                            OR: [
                              { ownerId: auth.user.sub },
                              { members: { some: { userId: auth.user.sub } } },
                            ],
                          },
                        },
                      ],
                    }),
              },
              // Reports explicitly shared with this user
              {
                shares: {
                  some: {
                    revokedAt: null,
                    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
                    AND: [
                      {
                        OR: [
                          { sharedWithUserId: auth.user.sub },
                          {
                            sharedWithEmail: {
                              equals: auth.user.email,
                              mode: "insensitive",
                            },
                          },
                        ],
                      },
                    ],
                  },
                },
              },
            ],
          },
          ...(projectId ? [{ projectId }] : []),
          ...(typeFilter && typeFilter.toLowerCase() !== "all"
            ? [{ type: { equals: typeFilter, mode: "insensitive" as const } }]
            : []),
          ...(statusFilter && statusFilter.toUpperCase() !== "ALL"
            ? [{ status: statusFilter.toUpperCase() as "DRAFT" | "PUBLISHED" | "VERIFIED" | "ARCHIVED" }]
            : archivedParam === "true"
              ? [{ status: "ARCHIVED" as const }]
              : archivedParam === "all"
                ? []
                : [{ status: { not: "ARCHIVED" as const } }]),
          ...(q
            ? [
                {
                  OR: [
                    { title: { contains: q, mode: "insensitive" as const } },
                    { summary: { contains: q, mode: "insensitive" as const } },
                    { type: { contains: q, mode: "insensitive" as const } },
                  ],
                },
              ]
            : []),
        ],
      },
      include: {
        author: { select: { id: true, name: true, email: true } },
        project: { select: { id: true, name: true } },
        _count: { select: { versions: true, shares: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
    });

    const formatted = reports.map((r) => ({
      id: r.id,
      title: r.title,
      type: r.type,
      status: r.status,
      summary: r.summary,
      tags: r.tags,
      version: r.version,
      projectId: r.projectId,
      projectName: r.project?.name ?? null,
      authorId: r.authorId,
      author: r.author.name || r.author.email,
      awseExecutionId: r.awseExecutionId,
      workflowExecutionId: r.workflowExecutionId,
      date: r.createdAt.toISOString(),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      versionsCount: r._count.versions,
      sharesCount: r._count.shares,
    }));

    return NextResponse.json({ success: true, data: formatted });
  } catch (err) {
    console.error("[reports GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const body = (await req.json()) as {
      title?: string;
      type?: string;
      status?: string;
      summary?: string;
      contentMarkdown?: string;
      sections?: unknown[];
      tags?: string[];
      projectId?: string | null;
      prompt?: string;
      model?: string;
      awseExecutionId?: string | null;
      awsePayload?: AwseExecutionPayload | null;
      workflowExecutionId?: string | null;
    };

    const title = body.title?.trim();
    if (!title) {
      return NextResponse.json({ success: false, error: "title is required" }, { status: 400 });
    }

    const projectId = body.projectId?.trim() || null;
    if (projectId) {
      const access = await requireProjectAccess(projectId, auth.user, "EDITOR");
      if (!access.ok) {
        return NextResponse.json({ success: false, error: access.error }, { status: access.status });
      }
    }

    const type = body.type?.trim() || "General";
    const status = ["DRAFT", "PUBLISHED", "VERIFIED", "ARCHIVED"].includes(
      (body.status ?? "").toUpperCase(),
    )
      ? ((body.status ?? "DRAFT").toUpperCase() as "DRAFT" | "PUBLISHED" | "VERIFIED" | "ARCHIVED")
      : "DRAFT";

    const providedSections = normalizeSections(body.sections);
    let resolvedSummary = body.summary?.trim() ?? "";
    let resolvedSections = providedSections;
    let resolvedMarkdown = body.contentMarkdown?.trim() ?? "";
    let resolvedTags = Array.isArray(body.tags)
      ? body.tags.map((t) => String(t).trim()).filter(Boolean)
      : [];
    let metadata: Record<string, unknown> = {};

    let awsePayload = body.awsePayload ?? null;
    if (!awsePayload && body.awseExecutionId?.trim()) {
      awsePayload = await fetchAwseExecutionFromUpstream(body.awseExecutionId.trim(), req);
    }

    if (providedSections.length > 0 || resolvedMarkdown.length > 0) {
      if (!resolvedMarkdown) {
        resolvedMarkdown = sectionsToMarkdown(title, resolvedSummary, providedSections);
      }
    } else {
      const synthesized = await synthesizeReportContent({
        title,
        type,
        prompt: body.prompt,
        summary: resolvedSummary,
        projectId,
        organizationId: auth.user.orgId,
        awsePayload,
        workflowExecutionId: body.workflowExecutionId,
        model: body.model,
      });
      resolvedSummary = synthesized.summary;
      resolvedSections = synthesized.sections;
      resolvedMarkdown = synthesized.contentMarkdown;
      if (resolvedTags.length === 0) resolvedTags = synthesized.tags;
      metadata = synthesized.metadata;
    }

    const created = await prisma.report.create({
      data: {
        title,
        type,
        status,
        summary: resolvedSummary,
        contentMarkdown: resolvedMarkdown,
        sections: resolvedSections as never,
        tags: resolvedTags,
        version: 1,
        projectId,
        organizationId: auth.user.orgId,
        authorId: auth.user.sub,
        awseExecutionId: body.awseExecutionId?.trim() || null,
        workflowExecutionId: body.workflowExecutionId?.trim() || null,
        metadata: metadata as never,
        versions: {
          create: {
            version: 1,
            title,
            summary: resolvedSummary,
            contentMarkdown: resolvedMarkdown,
            sections: resolvedSections as never,
            changelog: "Initial report generation",
            createdById: auth.user.sub,
          },
        },
      },
      include: {
        author: { select: { id: true, name: true, email: true } },
        project: { select: { id: true, name: true } },
      },
    });

    if (projectId) {
      await recordProjectActivity({
        projectId,
        organizationId: auth.user.orgId,
        actorId: auth.user.sub,
        actorName: auth.user.name || auth.user.email,
        action: "report.created",
        targetType: "report",
        targetId: created.id,
        summary: `Generated report "${created.title}" (${created.status}).`,
      });
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          ...created,
          author: created.author.name || created.author.email,
          projectName: created.project?.name ?? null,
          date: created.createdAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (err) {
    console.error("[reports POST]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
