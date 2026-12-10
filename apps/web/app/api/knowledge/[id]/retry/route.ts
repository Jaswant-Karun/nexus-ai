export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { retryDocumentJobs } from "@/lib/ai-job-worker";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  try {
    const result = await retryDocumentJobs(id, auth.user.orgId);
    const updatedDoc = await prisma.knowledgeDocument.findFirst({
      where: { id, organizationId: auth.user.orgId },
    });
    return NextResponse.json({ success: true, data: updatedDoc, jobResult: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Retry failed";
    const status = message.includes("not found") ? 404 : 400;
    return NextResponse.json({ success: false, error: message }, { status });
  }
}
