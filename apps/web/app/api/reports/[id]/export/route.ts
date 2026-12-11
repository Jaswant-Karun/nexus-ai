export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { generateReportPdfBuffer } from "@/lib/pdf-generator";
import {
  normalizeSections,
  requireReportAccess,
  sectionsToMarkdown,
} from "@/lib/project-report-service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const format = (req.nextUrl.searchParams.get("format") ?? "pdf").toLowerCase();
    const shareToken = req.nextUrl.searchParams.get("shareToken")?.trim();

    let reportData: {
      id: string;
      title: string;
      type: string;
      status: string;
      summary: string;
      contentMarkdown: string;
      sections: unknown;
      tags: string[];
      version: number;
      createdAt: Date;
      updatedAt: Date;
      authorName: string;
      projectName: string | null;
    } | null = null;

    if (shareToken) {
      const share = await prisma.reportShare.findUnique({
        where: { shareToken },
        include: {
          report: {
            include: {
              author: { select: { name: true, email: true } },
              project: { select: { name: true } },
            },
          },
        },
      });
      if (!share || share.reportId !== id || share.revokedAt) {
        return NextResponse.json({ success: false, error: "Invalid share token" }, { status: 403 });
      }
      if (share.expiresAt && share.expiresAt <= new Date()) {
        return NextResponse.json({ success: false, error: "Share link expired" }, { status: 410 });
      }
      const r = share.report;
      reportData = {
        ...r,
        authorName: r.author.name || r.author.email,
        projectName: r.project?.name ?? null,
      };
    } else {
      const auth = await requireAuth(req);
      if (!auth.ok) return auth.response;
      const access = await requireReportAccess(id, auth.user, "VIEW");
      if (!access.ok) {
        return NextResponse.json({ success: false, error: access.error }, { status: access.status });
      }
      const r = access.report;
      reportData = {
        ...r,
        authorName: r.author.name || r.author.email,
        projectName: r.project?.name ?? null,
      };
    }

    const safeSlug = reportData.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "nexus-report";

    const sections = normalizeSections(reportData.sections);

    if (format === "json") {
      const payload = JSON.stringify(
        {
          id: reportData.id,
          title: reportData.title,
          type: reportData.type,
          status: reportData.status,
          version: reportData.version,
          author: reportData.authorName,
          projectName: reportData.projectName,
          tags: reportData.tags,
          summary: reportData.summary,
          sections,
          contentMarkdown: reportData.contentMarkdown,
          exportedAt: new Date().toISOString(),
        },
        null,
        2,
      );
      return new NextResponse(payload, {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${safeSlug}-v${reportData.version}.json"`,
        },
      });
    }

    if (format === "md" || format === "markdown") {
      const md =
        reportData.contentMarkdown.trim() ||
        sectionsToMarkdown(reportData.title, reportData.summary, sections);
      return new NextResponse(md, {
        status: 200,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": `attachment; filename="${safeSlug}-v${reportData.version}.md"`,
        },
      });
    }

    const pdfBuffer = generateReportPdfBuffer({
      title: reportData.title,
      type: reportData.type,
      status: reportData.status,
      version: reportData.version,
      author: reportData.authorName,
      createdAt: reportData.createdAt.toISOString().slice(0, 10),
      projectName: reportData.projectName,
      tags: reportData.tags,
      summary: reportData.summary,
      sections,
      contentMarkdown: reportData.contentMarkdown,
    });

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeSlug}-v${reportData.version}.pdf"`,
        "Content-Length": String(pdfBuffer.length),
      },
    });
  } catch (err) {
    console.error("[reports/[id]/export GET]", err);
    return NextResponse.json({ success: false, error: "Export failed" }, { status: 500 });
  }
}
