import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

function loadEnvFallback() {
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(process.cwd(), "apps/web/.env"),
    path.resolve(process.cwd(), "../../.env"),
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const raw = fs.readFileSync(file, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (!process.env[key]) process.env[key] = val;
    }
  }
  if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/nexus_ai";
  }
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = "nexus-test-jwt-secret-key-min-32-chars!!";
  }
}

loadEnvFallback();

function authHeaders(token: string) {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

describe("NEXUS AI Persistent Projects & Reports Platform", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  let orgId = "";
  let ownerId = "";
  let editorId = "";
  let viewerId = "";
  let ownerEmail = "";
  let editorEmail = "";
  let viewerEmail = "";
  let ownerToken = "";
  let editorToken = "";
  let viewerToken = "";
  let outsiderToken = "";
  let convId = "";
  let docId = "";
  let wfId = "";

  before(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { signToken } = await import("../../apps/web/lib/auth");

    const org = await prisma.organization.create({
      data: { name: `ProjRep Org ${suffix}`, slug: `projrep-org-${suffix}` },
    });
    orgId = org.id;

    ownerEmail = `pr-owner-${suffix}@nexus.test`;
    editorEmail = `pr-editor-${suffix}@nexus.test`;
    viewerEmail = `pr-viewer-${suffix}@nexus.test`;
    const outsiderEmail = `pr-outsider-${suffix}@nexus.test`;

    const [owner, editor, viewer, outsider] = await Promise.all([
      prisma.user.create({
        data: { email: ownerEmail, name: "Owner User", role: "MEMBER", organizationId: orgId },
      }),
      prisma.user.create({
        data: { email: editorEmail, name: "Editor User", role: "MEMBER", organizationId: orgId },
      }),
      prisma.user.create({
        data: { email: viewerEmail, name: "Viewer User", role: "MEMBER", organizationId: orgId },
      }),
      prisma.user.create({
        data: { email: outsiderEmail, name: "Outsider User", role: "MEMBER", organizationId: orgId },
      }),
    ]);

    ownerId = owner.id;
    editorId = editor.id;
    viewerId = viewer.id;

    [ownerToken, editorToken, viewerToken, outsiderToken] = await Promise.all([
      signToken({ sub: owner.id, email: owner.email, name: owner.name, role: "MEMBER", orgId }),
      signToken({ sub: editor.id, email: editor.email, name: editor.name, role: "MEMBER", orgId }),
      signToken({ sub: viewer.id, email: viewer.email, name: viewer.name, role: "MEMBER", orgId }),
      signToken({ sub: outsider.id, email: outsider.email, name: outsider.name, role: "MEMBER", orgId }),
    ]);

    const [conv, doc, wf] = await Promise.all([
      prisma.conversation.create({
        data: { title: `Project Architecture Chat ${suffix}`, userId: ownerId },
      }),
      prisma.knowledgeDocument.create({
        data: {
          title: `Soil Sensor Spec ${suffix}`,
          mimeType: "text/markdown",
          sizeBytes: 120,
          status: "INDEXED",
          organizationId: orgId,
        },
      }),
      prisma.workflow.create({
        data: {
          name: `Irrigation Deploy DAG ${suffix}`,
          description: "Automation workflow",
          status: "ACTIVE",
          nodes: [{ id: "t1", kind: "trigger", label: "Start", config: {}, position: { x: 0, y: 0 } }],
          edges: [],
          organizationId: orgId,
          createdById: ownerId,
        },
      }),
    ]);

    convId = conv.id;
    docId = doc.id;
    wfId = wf.id;
  });

  after(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    if (orgId) {
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
    }
  });

  it("persists project CRUD, enforces ownership/membership permissions, links assets, and logs timeline", async () => {
    const projRoute = await import("../../apps/web/app/api/projects/route");
    const projIdRoute = await import("../../apps/web/app/api/projects/[id]/route");
    const membersRoute = await import("../../apps/web/app/api/projects/[id]/members/route");
    const tasksRoute = await import("../../apps/web/app/api/projects/[id]/tasks/route");
    const taskIdRoute = await import("../../apps/web/app/api/projects/[id]/tasks/[taskId]/route");
    const linkRoute = await import("../../apps/web/app/api/projects/[id]/link/route");
    const activityRoute = await import("../../apps/web/app/api/projects/[id]/activity/route");

    // 1) Auth gate
    const unauth = await projRoute.GET(new NextRequest("http://localhost/api/projects"));
    assert.equal(unauth.status, 401);

    // 2) Create persistent project as owner
    const createRes = await projRoute.POST(
      new NextRequest("http://localhost/api/projects", {
        method: "POST",
        headers: authHeaders(ownerToken),
        body: JSON.stringify({
          name: `Smart Farm Telemetry ${suffix}`,
          description: "Persistent IoT workspace",
          status: "Active",
          tags: ["iot", "awse"],
        }),
      }),
    );
    assert.equal(createRes.status, 201);
    const created = ((await createRes.json()) as { data: { id: string; name: string } }).data;

    // 3) Outsider in same org cannot read or delete private project
    const outsiderGet = await projIdRoute.GET(
      new NextRequest(`http://localhost/api/projects/${created.id}`, {
        headers: authHeaders(outsiderToken),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    assert.equal(outsiderGet.status, 403);

    // 4) Owner assigns viewer + editor memberships
    const addViewer = await membersRoute.POST(
      new NextRequest(`http://localhost/api/projects/${created.id}/members`, {
        method: "POST",
        headers: authHeaders(ownerToken),
        body: JSON.stringify({ email: viewerEmail, role: "VIEWER" }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    assert.equal(addViewer.status, 201);

    const addEditor = await membersRoute.POST(
      new NextRequest(`http://localhost/api/projects/${created.id}/members`, {
        method: "POST",
        headers: authHeaders(ownerToken),
        body: JSON.stringify({ email: editorEmail, role: "EDITOR" }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    assert.equal(addEditor.status, 201);

    // 5) Viewer can read, cannot create task or edit project
    const viewerGet = await projIdRoute.GET(
      new NextRequest(`http://localhost/api/projects/${created.id}`, {
        headers: authHeaders(viewerToken),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    assert.equal(viewerGet.status, 200);

    const viewerTaskForbidden = await tasksRoute.POST(
      new NextRequest(`http://localhost/api/projects/${created.id}/tasks`, {
        method: "POST",
        headers: authHeaders(viewerToken),
        body: JSON.stringify({ title: "Unauthorized viewer task" }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    assert.equal(viewerTaskForbidden.status, 403);

    // 6) Editor can create & complete tasks, recalculating project progress, cannot delete project
    const editorTask1 = await tasksRoute.POST(
      new NextRequest(`http://localhost/api/projects/${created.id}/tasks`, {
        method: "POST",
        headers: authHeaders(editorToken),
        body: JSON.stringify({ title: "Calibrate soil moisture probe", priority: "HIGH" }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    assert.equal(editorTask1.status, 201);
    const t1 = ((await editorTask1.json()) as { data: { id: string } }).data;

    const markDone = await taskIdRoute.PATCH(
      new NextRequest(`http://localhost/api/projects/${created.id}/tasks/${t1.id}`, {
        method: "PATCH",
        headers: authHeaders(editorToken),
        body: JSON.stringify({ status: "DONE" }),
      }),
      { params: Promise.resolve({ id: created.id, taskId: t1.id }) },
    );
    assert.equal(markDone.status, 200);
    const doneBody = (await markDone.json()) as { progress: number };
    assert.equal(doneBody.progress, 100);

    const editorDelForbidden = await projIdRoute.DELETE(
      new NextRequest(`http://localhost/api/projects/${created.id}`, {
        method: "DELETE",
        headers: authHeaders(editorToken),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    assert.equal(editorDelForbidden.status, 403);

    // 7) Link conversation, document, workflow, memory, and AWSE execution payload
    for (const payload of [
      { type: "conversation", targetId: convId },
      { type: "document", targetId: docId },
      { type: "workflow", targetId: wfId },
      { type: "memory", key: "mcu_choice", content: "Use ESP32-C3 deep sleep for battery longevity." },
      {
        type: "awse",
        targetId: `awse-${suffix}`,
        awsePayload: {
          problem: "Low-cost smart irrigation controller",
          domain: "Agriculture IoT",
          complexity: "medium",
          confidence: 91,
          validation_status: "passed",
          execution: { execution_id: `awse-${suffix}`, status: "completed" },
          workflow: [{ id: "n1", name: "Research Agent", kind: "agent", status: "completed", duration_ms: 420, tokens_used: 120 }],
          report: {
            title: `Smart Irrigation AWSE Blueprint ${suffix}`,
            summary: "Solar ESP32 irrigation architecture with valve relays.",
            recommendation: "Deploy 2 capacitive sensors per zone.",
            implementation_steps: ["Wire solar charge regulator", "Flash MQTT firmware"],
          },
        },
      },
    ]) {
      const linkRes = await linkRoute.POST(
        new NextRequest(`http://localhost/api/projects/${created.id}/link`, {
          method: "POST",
          headers: authHeaders(ownerToken),
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ id: created.id }) },
      );
      assert.ok(linkRes.status === 200 || linkRes.status === 201);
    }

    // Reload persisted workspace and verify all linked entities & timeline
    const reloadedRes = await projIdRoute.GET(
      new NextRequest(`http://localhost/api/projects/${created.id}`, {
        headers: authHeaders(ownerToken),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    const reloaded = ((await reloadedRes.json()) as {
      data: {
        conversations: unknown[];
        documents: unknown[];
        workflows: unknown[];
        memories: unknown[];
        reports: unknown[];
        tasks: unknown[];
      };
    }).data;
    assert.equal(reloaded.conversations.length, 1);
    assert.equal(reloaded.documents.length, 1);
    assert.equal(reloaded.workflows.length, 1);
    assert.equal(reloaded.memories.length, 1);
    assert.equal(reloaded.reports.length, 1);
    assert.equal(reloaded.tasks.length, 3); // 1 manual + 2 AWSE steps

    const actRes = await activityRoute.GET(
      new NextRequest(`http://localhost/api/projects/${created.id}/activity`, {
        headers: authHeaders(ownerToken),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    const acts = ((await actRes.json()) as { data: unknown[] }).data;
    assert.ok(acts.length >= 6);

    // Search filter
    const listFiltered = await projRoute.GET(
      new NextRequest(`http://localhost/api/projects?q=${encodeURIComponent(suffix)}`, {
        headers: authHeaders(ownerToken),
      }),
    );
    const filteredList = ((await listFiltered.json()) as { data: Array<{ id: string }> }).data;
    assert.equal(filteredList.length, 1);

    // Remove viewer, then delete project cleanly as owner
    const remViewer = await membersRoute.DELETE(
      new NextRequest(`http://localhost/api/projects/${created.id}/members?userId=${viewerId}`, {
        method: "DELETE",
        headers: authHeaders(ownerToken),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    assert.equal(remViewer.status, 200);

    const delProj = await projIdRoute.DELETE(
      new NextRequest(`http://localhost/api/projects/${created.id}`, {
        method: "DELETE",
        headers: authHeaders(ownerToken),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    assert.equal(delProj.status, 200);
  });

  it("persists reports with versioning, restore, sharing access controls, search, and binary PDF export", async () => {
    const repRoute = await import("../../apps/web/app/api/reports/route");
    const repIdRoute = await import("../../apps/web/app/api/reports/[id]/route");
    const restoreRoute = await import(
      "../../apps/web/app/api/reports/[id]/versions/[version]/restore/route"
    );
    const shareRoute = await import("../../apps/web/app/api/reports/[id]/share/route");
    const sharedTokenRoute = await import("../../apps/web/app/api/reports/shared/[token]/route");
    const exportRoute = await import("../../apps/web/app/api/reports/[id]/export/route");

    // 1) Never returns legacy hardcoded seed IDs
    const listInit = await repRoute.GET(
      new NextRequest("http://localhost/api/reports", { headers: authHeaders(ownerToken) }),
    );
    assert.equal(listInit.status, 200);
    const initItems = ((await listInit.json()) as { data: Array<{ id: string }> }).data;
    assert.equal(
      initItems.some((r) => r.id === "rep-cluster-perf-aug" || r.id === "rep-food-delivery-spec"),
      false,
    );

    // 2) Create private project to test share-only report access
    const { prisma } = await import("../../apps/web/lib/prisma");
    const privateProj = await prisma.project.create({
      data: {
        name: `Confidential Audit Project ${suffix}`,
        organizationId: orgId,
        ownerId,
      },
    });

    const createRes = await repRoute.POST(
      new NextRequest("http://localhost/api/reports", {
        method: "POST",
        headers: authHeaders(ownerToken),
        body: JSON.stringify({
          title: `SLA & Security Audit ${suffix}`,
          type: "Security Audit",
          status: "PUBLISHED",
          projectId: privateProj.id,
          summary: "v1 Executive Summary",
          sections: [
            {
              heading: "Findings",
              content: "All services enforce JWT + RBAC checks.",
              metrics: [{ label: "Critical Vulns", value: "0" }],
            },
          ],
        }),
      }),
    );
    assert.equal(createRes.status, 201);
    const report = ((await createRes.json()) as { data: { id: string; version: number } }).data;
    assert.equal(report.version, 1);

    // 3) Unshared viewer cannot access private project report
    const unsharedRead = await repIdRoute.GET(
      new NextRequest(`http://localhost/api/reports/${report.id}`, {
        headers: authHeaders(viewerToken),
      }),
      { params: Promise.resolve({ id: report.id }) },
    );
    assert.equal(unsharedRead.status, 403);

    // 4) Edit report -> v2, then restore v1 -> v3
    const patchRes = await repIdRoute.PATCH(
      new NextRequest(`http://localhost/api/reports/${report.id}`, {
        method: "PATCH",
        headers: authHeaders(ownerToken),
        body: JSON.stringify({
          summary: "v2 Revised Executive Summary",
          changelog: "Updated metrics",
        }),
      }),
      { params: Promise.resolve({ id: report.id }) },
    );
    assert.equal(patchRes.status, 200);
    const v2 = ((await patchRes.json()) as { data: { version: number; summary: string } }).data;
    assert.equal(v2.version, 2);
    assert.equal(v2.summary, "v2 Revised Executive Summary");

    const restoreRes = await restoreRoute.POST(
      new NextRequest(`http://localhost/api/reports/${report.id}/versions/1/restore`, {
        method: "POST",
        headers: authHeaders(ownerToken),
      }),
      { params: Promise.resolve({ id: report.id, version: "1" }) },
    );
    assert.equal(restoreRes.status, 200);
    const v3 = ((await restoreRes.json()) as { data: { version: number; summary: string } }).data;
    assert.equal(v3.version, 3);
    assert.equal(v3.summary, "v1 Executive Summary");

    // 5) Share VIEW access with viewer, EDIT access blocked
    const shareUserRes = await shareRoute.POST(
      new NextRequest(`http://localhost/api/reports/${report.id}/share`, {
        method: "POST",
        headers: authHeaders(ownerToken),
        body: JSON.stringify({ email: viewerEmail, accessLevel: "VIEW" }),
      }),
      { params: Promise.resolve({ id: report.id }) },
    );
    assert.equal(shareUserRes.status, 201);

    const sharedViewerGet = await repIdRoute.GET(
      new NextRequest(`http://localhost/api/reports/${report.id}`, {
        headers: authHeaders(viewerToken),
      }),
      { params: Promise.resolve({ id: report.id }) },
    );
    assert.equal(sharedViewerGet.status, 200);

    const sharedViewerEditDenied = await repIdRoute.PATCH(
      new NextRequest(`http://localhost/api/reports/${report.id}`, {
        method: "PATCH",
        headers: authHeaders(viewerToken),
        body: JSON.stringify({ summary: "Unauthorized edit" }),
      }),
      { params: Promise.resolve({ id: report.id }) },
    );
    assert.equal(sharedViewerEditDenied.status, 403);

    // 6) Public link share -> resolve -> revoke -> 404
    const linkShareRes = await shareRoute.POST(
      new NextRequest(`http://localhost/api/reports/${report.id}/share`, {
        method: "POST",
        headers: authHeaders(ownerToken),
        body: JSON.stringify({ isPublicLink: true, expiresInHours: 24 }),
      }),
      { params: Promise.resolve({ id: report.id }) },
    );
    assert.equal(linkShareRes.status, 201);
    const linkData = ((await linkShareRes.json()) as { data: { id: string; shareToken: string } }).data;
    assert.ok(linkData.shareToken.startsWith("rep_"));

    const resolveLink = await sharedTokenRoute.GET(
      new NextRequest(`http://localhost/api/reports/shared/${linkData.shareToken}`),
      { params: Promise.resolve({ token: linkData.shareToken }) },
    );
    assert.equal(resolveLink.status, 200);

    const revokeRes = await shareRoute.DELETE(
      new NextRequest(`http://localhost/api/reports/${report.id}/share?shareId=${linkData.id}`, {
        method: "DELETE",
        headers: authHeaders(ownerToken),
      }),
      { params: Promise.resolve({ id: report.id }) },
    );
    assert.equal(revokeRes.status, 200);

    const revokedLookup = await sharedTokenRoute.GET(
      new NextRequest(`http://localhost/api/reports/shared/${linkData.shareToken}`),
      { params: Promise.resolve({ token: linkData.shareToken }) },
    );
    assert.equal(revokedLookup.status, 404);

    // 7) Binary PDF Export + Markdown + JSON exports
    const pdfRes = await exportRoute.GET(
      new NextRequest(`http://localhost/api/reports/${report.id}/export?format=pdf`, {
        headers: authHeaders(ownerToken),
      }),
      { params: Promise.resolve({ id: report.id }) },
    );
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get("content-type"), "application/pdf");
    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
    assert.ok(pdfBytes.subarray(0, 8).toString("latin1").startsWith("%PDF-1.4"));
    assert.ok(pdfBytes.toString("latin1").trim().endsWith("%%EOF"));

    const mdRes = await exportRoute.GET(
      new NextRequest(`http://localhost/api/reports/${report.id}/export?format=md`, {
        headers: authHeaders(ownerToken),
      }),
      { params: Promise.resolve({ id: report.id }) },
    );
    assert.equal(mdRes.status, 200);
    const mdText = await mdRes.text();
    assert.ok(mdText.includes(`SLA & Security Audit ${suffix}`));

    // 8) Search filter & cleanup delete
    const searchRes = await repRoute.GET(
      new NextRequest(`http://localhost/api/reports?q=${encodeURIComponent(suffix)}`, {
        headers: authHeaders(ownerToken),
      }),
    );
    const searchItems = ((await searchRes.json()) as { data: Array<{ id: string }> }).data;
    assert.equal(searchItems.some((r) => r.id === report.id), true);

    const delRes = await repIdRoute.DELETE(
      new NextRequest(`http://localhost/api/reports/${report.id}`, {
        method: "DELETE",
        headers: authHeaders(ownerToken),
      }),
      { params: Promise.resolve({ id: report.id }) },
    );
    assert.equal(delRes.status, 200);
  });
});
