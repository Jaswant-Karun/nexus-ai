export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import {
  buildReportFromAwseExecution,
  fetchAwseExecutionFromUpstream,
  recalculateProjectProgress,
  recordProjectActivity,
  requireProjectAccess,
  type AwseExecutionPayload,
} from "@/lib/project-report-service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const access = await requireProjectAccess(id, auth.user, "EDITOR");
    if (!access.ok) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }

    const body = (await req.json()) as {
      type:
        | "conversation"
        | "document"
        | "storageFile"
        | "workflow"
        | "execution"
        | "awse"
        | "memory";
      targetId?: string;
      unlink?: boolean;
      awsePayload?: AwseExecutionPayload;
      content?: string;
      key?: string;
    };

    const nextProjectId = body.unlink ? null : id;

    switch (body.type) {
      case "conversation": {
        if (!body.targetId) {
          return NextResponse.json({ success: false, error: "targetId is required" }, { status: 400 });
        }
        const conv = await prisma.conversation.findFirst({
          where: { id: body.targetId, userId: auth.user.sub },
        });
        if (!conv) {
          return NextResponse.json({ success: false, error: "Conversation not found" }, { status: 404 });
        }
        await prisma.conversation.update({
          where: { id: conv.id },
          data: { projectId: nextProjectId },
        });
        await recordProjectActivity({
          projectId: id,
          organizationId: auth.user.orgId,
          actorId: auth.user.sub,
          actorName: auth.user.name || auth.user.email,
          action: body.unlink ? "conversation.unlinked" : "conversation.linked",
          targetType: "conversation",
          targetId: conv.id,
          summary: `${body.unlink ? "Unlinked" : "Linked"} conversation "${conv.title}".`,
        });
        return NextResponse.json({ success: true });
      }

      case "document": {
        if (!body.targetId) {
          return NextResponse.json({ success: false, error: "targetId is required" }, { status: 400 });
        }
        const doc = await prisma.knowledgeDocument.findFirst({
          where: { id: body.targetId, organizationId: auth.user.orgId },
        });
        if (!doc) {
          return NextResponse.json({ success: false, error: "Document not found" }, { status: 404 });
        }
        await prisma.knowledgeDocument.update({
          where: { id: doc.id },
          data: { projectId: nextProjectId },
        });
        await recordProjectActivity({
          projectId: id,
          organizationId: auth.user.orgId,
          actorId: auth.user.sub,
          actorName: auth.user.name || auth.user.email,
          action: body.unlink ? "document.unlinked" : "document.linked",
          targetType: "document",
          targetId: doc.id,
          summary: `${body.unlink ? "Unlinked" : "Linked"} document "${doc.title}".`,
        });
        return NextResponse.json({ success: true });
      }

      case "storageFile": {
        if (!body.targetId) {
          return NextResponse.json({ success: false, error: "targetId is required" }, { status: 400 });
        }
        const file = await prisma.storageFile.findFirst({
          where: { id: body.targetId, organizationId: auth.user.orgId },
        });
        if (!file) {
          return NextResponse.json({ success: false, error: "File not found" }, { status: 404 });
        }
        await prisma.storageFile.update({
          where: { id: file.id },
          data: { projectId: nextProjectId },
        });
        await recordProjectActivity({
          projectId: id,
          organizationId: auth.user.orgId,
          actorId: auth.user.sub,
          actorName: auth.user.name || auth.user.email,
          action: body.unlink ? "file.unlinked" : "file.linked",
          targetType: "file",
          targetId: file.id,
          summary: `${body.unlink ? "Unlinked" : "Linked"} storage file "${file.name}".`,
        });
        return NextResponse.json({ success: true });
      }

      case "workflow": {
        if (!body.targetId) {
          return NextResponse.json({ success: false, error: "targetId is required" }, { status: 400 });
        }
        const wf = await prisma.workflow.findFirst({
          where: { id: body.targetId, organizationId: auth.user.orgId },
        });
        if (!wf) {
          return NextResponse.json({ success: false, error: "Workflow not found" }, { status: 404 });
        }
        await prisma.workflow.update({
          where: { id: wf.id },
          data: { projectId: nextProjectId },
        });
        await recordProjectActivity({
          projectId: id,
          organizationId: auth.user.orgId,
          actorId: auth.user.sub,
          actorName: auth.user.name || auth.user.email,
          action: body.unlink ? "workflow.unlinked" : "workflow.linked",
          targetType: "workflow",
          targetId: wf.id,
          summary: `${body.unlink ? "Unlinked" : "Linked"} workflow "${wf.name}".`,
        });
        return NextResponse.json({ success: true });
      }

      case "execution": {
        if (!body.targetId) {
          return NextResponse.json({ success: false, error: "targetId is required" }, { status: 400 });
        }
        const exec = await prisma.workflowExecution.findFirst({
          where: { id: body.targetId, organizationId: auth.user.orgId },
        });
        if (!exec) {
          return NextResponse.json({ success: false, error: "Execution not found" }, { status: 404 });
        }
        await prisma.workflowExecution.update({
          where: { id: exec.id },
          data: { projectId: nextProjectId },
        });
        await recordProjectActivity({
          projectId: id,
          organizationId: auth.user.orgId,
          actorId: auth.user.sub,
          actorName: auth.user.name || auth.user.email,
          action: "execution.linked",
          targetType: "execution",
          targetId: exec.id,
          summary: `${body.unlink ? "Unlinked" : "Linked"} workflow execution (${exec.id}).`,
        });
        return NextResponse.json({ success: true });
      }

      case "memory": {
        const content = body.content?.trim();
        if (!content) {
          return NextResponse.json({ success: false, error: "Memory content is required" }, { status: 400 });
        }
        const mem = await prisma.conversationMemory.create({
          data: {
            userId: auth.user.sub,
            organizationId: auth.user.orgId,
            projectId: id,
            scope: "project",
            key: body.key?.trim() || "project_note",
            content,
            importance: 0.8,
            approved: true,
          },
        });
        await recordProjectActivity({
          projectId: id,
          organizationId: auth.user.orgId,
          actorId: auth.user.sub,
          actorName: auth.user.name || auth.user.email,
          action: "memory.added",
          targetType: "memory",
          targetId: mem.id,
          summary: `Recorded project memory "${mem.key ?? "note"}".`,
        });
        return NextResponse.json({ success: true, data: mem }, { status: 201 });
      }

      case "awse": {
        const awseId = body.targetId?.trim() || body.awsePayload?.execution?.execution_id || "";
        const payload =
          body.awsePayload ?? (awseId ? await fetchAwseExecutionFromUpstream(awseId, req) : null);
        if (!payload) {
          return NextResponse.json(
            { success: false, error: "AWSE execution payload unavailable" },
            { status: 404 },
          );
        }

        const built = buildReportFromAwseExecution(payload);
        const createdReport = await prisma.report.create({
          data: {
            title: built.title,
            type: built.type,
            status: "PUBLISHED",
            summary: built.summary,
            contentMarkdown: built.contentMarkdown,
            sections: built.sections as never,
            tags: built.tags,
            version: 1,
            projectId: id,
            organizationId: auth.user.orgId,
            authorId: auth.user.sub,
            awseExecutionId: awseId || null,
            versions: {
              create: {
                version: 1,
                title: built.title,
                summary: built.summary,
                contentMarkdown: built.contentMarkdown,
                sections: built.sections as never,
                changelog: "Generated from AWSE execution",
                createdById: auth.user.sub,
              },
            },
          },
        });

        let createdTasks = 0;
        if (built.implementationSteps.length > 0) {
          const basePos = await prisma.projectTask.count({ where: { projectId: id } });
          await prisma.projectTask.createMany({
            data: built.implementationSteps.map((step, i) => ({
              projectId: id,
              organizationId: auth.user.orgId,
              title: step.slice(0, 240),
              status: "TODO",
              priority: "HIGH",
              assigneeType: "AGENT",
              assigneeName: "AWSE Orchestrator",
              position: basePos + i,
              awseExecutionId: awseId || null,
              createdById: auth.user.sub,
            })),
          });
          createdTasks = built.implementationSteps.length;
          await recalculateProjectProgress(id);
        }

        await recordProjectActivity({
          projectId: id,
          organizationId: auth.user.orgId,
          actorId: auth.user.sub,
          actorName: auth.user.name || auth.user.email,
          action: "awse.imported",
          targetType: "report",
          targetId: createdReport.id,
          summary: `Imported AWSE execution into report "${createdReport.title}"${createdTasks ? ` and ${createdTasks} task(s)` : ""}.`,
        });

        return NextResponse.json({
          success: true,
          data: { report: createdReport, tasksCreated: createdTasks },
        });
      }

      default:
        return NextResponse.json({ success: false, error: "Unsupported link type" }, { status: 400 });
    }
  } catch (err) {
    console.error("[projects/[id]/link POST]", err);
    return NextResponse.json({ success: false, error: "Failed to link asset" }, { status: 500 });
  }
}
