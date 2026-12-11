export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { requireReportAccess } from "@/lib/project-report-service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string; version: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { id, version } = await context.params;
    const access = await requireReportAccess(id, auth.user, "EDIT");
    if (!access.ok) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }

    const versionNum = Number.parseInt(version, 10);
    if (!Number.isInteger(versionNum) || versionNum <= 0) {
      return NextResponse.json({ success: false, error: "Invalid version number" }, { status: 400 });
    }

    const target = await prisma.reportVersion.findUnique({
      where: { reportId_version: { reportId: id, version: versionNum } },
    });
    if (!target) {
      return NextResponse.json({ success: false, error: `Version v${versionNum} not found` }, { status: 404 });
    }

    const nextVersion = access.report.version + 1;
    const restored = await prisma.$transaction(async (tx) => {
      const updated = await tx.report.update({
        where: { id },
        data: {
          title: target.title,
          summary: target.summary,
          contentMarkdown: target.contentMarkdown,
          sections: (target.sections ?? undefined) as never,
          version: nextVersion,
        },
      });

      await tx.reportVersion.create({
        data: {
          reportId: id,
          version: nextVersion,
          title: target.title,
          summary: target.summary,
          contentMarkdown: target.contentMarkdown,
          sections: (target.sections ?? undefined) as never,
          changelog: `Restored from v${versionNum}`,
          createdById: auth.user.sub,
        },
      });

      return updated;
    });

    return NextResponse.json({ success: true, data: restored });
  } catch (err) {
    console.error("[reports/[id]/versions restore POST]", err);
    return NextResponse.json({ success: false, error: "Failed to restore report version" }, { status: 500 });
  }
}
