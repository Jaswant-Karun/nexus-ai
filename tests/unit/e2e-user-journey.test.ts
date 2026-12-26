import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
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
process.env.DISABLE_BG_JOB_WORKER = "1";

describe("NEXUS AI Complete 20-Step User Journey & Failure Modes E2E", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const email = `e2e-user-${suffix}@nexus.test`;
  const password = "E2eJourney!2026#Secure";
  let orgId = "";
  let userId = "";
  let accessToken = "";
  let projectId = "";
  let reportId = "";
  let conversationId = "";
  let mockCoreApi: http.Server | null = null;
  let prevCoreApiUrl: string | undefined;

  before(async () => {
    prevCoreApiUrl = process.env.CORE_API_URL;
    mockCoreApi = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => {
        body += c.toString("utf8");
      });
      req.on("end", () => {
        const url = req.url ?? "";
        res.setHeader("Content-Type", "application/json");
        if (url.startsWith("/v1/orchestration/plan")) {
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              execution_id: `exec_e2e_${suffix}`,
              status: "planned",
              problem_understanding: {
                objective: "Design a low-cost smart irrigation system for small farmers.",
                constraints: ["Low cost", "Intermittent 2G rural connectivity"],
                expected_outcomes: ["Hardware BOM", "Offline-first telemetry plan"],
                domain: "agriculture_iot",
                complexity: "high",
                missing_information: [],
                clarification_needed: false,
                clarification_questions: [],
              },
              selected_agents: [
                { agent_type: "research", name: "Research Agent", reason: "Gather sensor benchmarks", tools: ["search"], model: "auto", permissions: ["read"], parallel_group: 1 },
                { agent_type: "knowledge", name: "Knowledge Agent", reason: "Retrieve RAG docs", tools: ["rag"], model: "auto", permissions: ["read"], parallel_group: 1 },
                { agent_type: "critic", name: "Critic Agent", reason: "Audit claims", tools: [], model: "auto", permissions: ["read"], parallel_group: 2 },
                { agent_type: "validator", name: "Validator Agent", reason: "Validate schema", tools: [], model: "auto", permissions: ["read"], parallel_group: 3 },
              ],
              workflow_graph: [
                { id: "n1", name: "Research", kind: "agent", agent_type: "research", status: "pending", depends_on: [] },
                { id: "n2", name: "RAG", kind: "agent", agent_type: "knowledge", status: "pending", depends_on: [] },
                { id: "n3", name: "Critic", kind: "critic", agent_type: "critic", status: "pending", depends_on: ["n1", "n2"] },
                { id: "n4", name: "Validator", kind: "validator", agent_type: "validator", status: "pending", depends_on: ["n3"] },
              ],
            }),
          );
          return;
        }
        if (url.startsWith("/v1/orchestration/execute")) {
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              execution_id: `exec_e2e_${suffix}`,
              status: "completed",
              problem_understanding: { domain: "agriculture_iot", complexity: "high" },
              selected_agents: [
                { agent_type: "research", name: "Research Agent" },
                { agent_type: "knowledge", name: "Knowledge Agent" },
                { agent_type: "critic", name: "Critic Agent" },
                { agent_type: "validator", name: "Validator Agent" },
              ],
              workflow_graph: [
                { id: "n1", name: "Research", status: "completed", depends_on: [] },
                { id: "n2", name: "RAG", status: "completed", depends_on: [] },
                { id: "n3", name: "Critic", status: "completed", depends_on: ["n1", "n2"] },
                { id: "n4", name: "Validator", status: "completed", depends_on: ["n3"] },
              ],
              rag_used: true,
              research_used: true,
              critic_summary: { verdict: "approved", passed: true, overall_score: 0.91 },
              validation_summary: { passed: true, checks: [{ name: "schema", status: "pass", details: "OK" }] },
              final_solution: "Use ESP32 + capacitive soil moisture sensors + LoRa/2G store-and-forward gateway.",
            }),
          );
          return;
        }
        if (url.startsWith("/v1/orchestration/executions")) {
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              executions: [
                {
                  execution_id: `exec_e2e_${suffix}`,
                  status: "completed",
                  domain: "agriculture_iot",
                  complexity: "high",
                },
              ],
            }),
          );
          return;
        }
        res.statusCode = 404;
        res.end(JSON.stringify({ error: "Not found", bodyLength: body.length }));
      });
    });

    await new Promise<void>((resolve) => mockCoreApi!.listen(0, "127.0.0.1", resolve));
    const addr = mockCoreApi.address() as net.AddressInfo;
    process.env.CORE_API_URL = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (prevCoreApiUrl === undefined) delete process.env.CORE_API_URL;
    else process.env.CORE_API_URL = prevCoreApiUrl;
    mockCoreApi?.close();

    const { prisma } = await import("../../apps/web/lib/prisma");
    if (orgId) {
      await prisma.reportShare.deleteMany({ where: { organizationId: orgId } });
      await prisma.reportVersion.deleteMany({ where: { report: { organizationId: orgId } } });
      await prisma.report.deleteMany({ where: { organizationId: orgId } });
      await prisma.projectActivity.deleteMany({ where: { organizationId: orgId } });
      await prisma.projectTask.deleteMany({ where: { organizationId: orgId } });
      await prisma.projectMember.deleteMany({ where: { project: { organizationId: orgId } } });
      await prisma.knowledgeChunk.deleteMany({ where: { document: { organizationId: orgId } } });
      await prisma.knowledgeDocument.deleteMany({ where: { organizationId: orgId } });
      await prisma.aiProcessingJob.deleteMany({ where: { file: { organizationId: orgId } } });
      await prisma.storageFile.deleteMany({ where: { organizationId: orgId } });
      await prisma.message.deleteMany({ where: { conversation: { user: { organizationId: orgId } } } });
      await prisma.conversation.deleteMany({ where: { user: { organizationId: orgId } } });
      await prisma.project.deleteMany({ where: { organizationId: orgId } });
      await prisma.securityAuditLog.deleteMany({ where: { organizationId: orgId } });
      await prisma.verificationToken.deleteMany({ where: { user: { organizationId: orgId } } });
      await prisma.userSession.deleteMany({ where: { user: { organizationId: orgId } } });
      await prisma.user.deleteMany({ where: { organizationId: orgId } });
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  });

  it("completes the 20-step journey from registration to PDF export and reopened project chat", async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const auth = await import("../../apps/web/lib/auth");
    const { POST: registerPost } = await import("../../apps/web/app/api/auth/register/route");
    const { GET: verifyEmailGet } = await import("../../apps/web/app/api/auth/verify-email/route");
    const { POST: loginPost } = await import("../../apps/web/app/api/auth/login/route");
    const { POST: projectPost } = await import("../../apps/web/app/api/projects/route");
    const { GET: projectDetailGet } = await import("../../apps/web/app/api/projects/[id]/route");
    const { POST: projectLinkPost } = await import("../../apps/web/app/api/projects/[id]/link/route");
    const { GET: projectActivityGet } = await import("../../apps/web/app/api/projects/[id]/activity/route");
    const { POST: knowledgePost, GET: knowledgeGet } = await import("../../apps/web/app/api/knowledge/route");
    const { POST: orchActionPost } = await import("../../apps/web/app/api/orchestration/[action]/route");
    const { GET: orchExecsGet } = await import("../../apps/web/app/api/orchestration/executions/route");
    const { POST: reportPost } = await import("../../apps/web/app/api/reports/route");
    const { GET: reportExportGet } = await import("../../apps/web/app/api/reports/[id]/export/route");
    const { POST: convPost } = await import("../../apps/web/app/api/conversations/route");
    const { POST: msgPost, GET: msgGet } = await import("../../apps/web/app/api/conversations/[id]/messages/route");

    // 1. Register
    const regRes = await registerPost(
      new NextRequest("http://localhost:3000/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "E2E Farmer Architect",
          email,
          password,
          organizationName: `E2E Org ${suffix}`,
        }),
      }),
    );
    assert.equal(regRes.status, 201);
    const regJson = (await regRes.json()) as { success: boolean; user: { id: string; orgId: string } };
    assert.equal(regJson.success, true);
    userId = regJson.user.id;
    orgId = regJson.user.orgId;

    // 2. Verify Email (simulate clicking link with a fresh hashed token bound to user)
    const rawVerifyToken = auth.generateOpaqueToken("nx_ev_", 24);
    await prisma.verificationToken.create({
      data: {
        userId,
        email,
        type: "EMAIL_VERIFY",
        tokenHash: auth.hashToken(rawVerifyToken),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    const verifyRes = await verifyEmailGet(
      new NextRequest(`http://localhost:3000/api/auth/verify-email?token=${encodeURIComponent(rawVerifyToken)}`),
    );
    assert.equal(verifyRes.status, 200);
    const verifiedUser = await prisma.user.findUnique({ where: { id: userId } });
    assert.ok(verifiedUser?.emailVerifiedAt);

    // 3. Login
    const loginRes = await loginPost(
      new NextRequest("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      }),
    );
    assert.equal(loginRes.status, 200);
    const loginJson = (await loginRes.json()) as { success: boolean; token: string };
    assert.equal(loginJson.success, true);
    accessToken = loginJson.token;
    const authHeaders = {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    };

    // 4. Create Project
    const projRes = await projectPost(
      new NextRequest("http://localhost:3000/api/projects", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          name: "Smart Irrigation System",
          description: "Low-cost smart irrigation for small farmers under 2G connectivity.",
          domain: "agriculture_iot",
        }),
      }),
    );
    assert.equal(projRes.status, 201);
    const projJson = (await projRes.json()) as { success: boolean; data: { id: string } };
    projectId = projJson.data.id;

    // 11. Upload RAG document (available before AWSE runs)
    const knowRes = await knowledgePost(
      new NextRequest("http://localhost:3000/api/knowledge", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          title: "Rural 2G IoT Telemetry Spec",
          content: "Use MQTT-SN with store-and-forward flash buffering for 2G dropouts.",
          projectId,
        }),
      }),
    );
    assert.equal(knowRes.status, 201);
    const knowListRes = await knowledgeGet(
      new NextRequest("http://localhost:3000/api/knowledge", { headers: authHeaders }),
    );
    assert.equal(knowListRes.status, 200);

    // 5-15. Submit problem -> AWSE Plan -> Execute (domain, agents, DAG, RAG, Research, Critic, Validator, Final Solution)
    const problemText = "Design a low-cost smart irrigation system for small farmers with intermittent 2G connectivity.";
    const planRes = await orchActionPost(
      new NextRequest("http://localhost:3000/api/orchestration/plan", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ problem: problemText }),
      }),
      { params: Promise.resolve({ action: "plan" }) },
    );
    assert.equal(planRes.status, 200);
    const planJson = (await planRes.json()) as {
      problem_understanding: { domain: string; complexity: string };
      selected_agents: Array<{ agent_type: string }>;
      workflow_graph: Array<{ id: string }>;
    };
    assert.equal(planJson.problem_understanding.domain, "agriculture_iot");
    assert.ok(planJson.selected_agents.length >= 4);
    assert.ok(planJson.workflow_graph.length >= 4);

    const execRes = await orchActionPost(
      new NextRequest("http://localhost:3000/api/orchestration/execute", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ problem: problemText, execution_mode: "auto" }),
      }),
      { params: Promise.resolve({ action: "execute" }) },
    );
    assert.equal(execRes.status, 200);
    const execJson = (await execRes.json()) as {
      execution_id: string;
      status: string;
      rag_used: boolean;
      research_used: boolean;
      critic_summary: { passed: boolean };
      validation_summary: { passed: boolean };
      final_solution: string;
    };
    assert.equal(execJson.status, "completed");
    assert.equal(execJson.rag_used, true);
    assert.equal(execJson.research_used, true);
    assert.equal(execJson.critic_summary.passed, true);
    assert.equal(execJson.validation_summary.passed, true);
    assert.ok(execJson.final_solution.includes("ESP32"));

    // 16. Save execution reference in Project
    const linkExecRes = await projectLinkPost(
      new NextRequest(`http://localhost:3000/api/projects/${projectId}/link`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          type: "awse",
          awsePayload: execJson,
        }),
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    assert.equal(linkExecRes.status, 200);

    // 17. View execution history & project activity
    const histRes = await orchExecsGet(
      new NextRequest("http://localhost:3000/api/orchestration/executions?limit=10", { headers: authHeaders }),
    );
    assert.equal(histRes.status, 200);
    const actRes = await projectActivityGet(
      new NextRequest(`http://localhost:3000/api/projects/${projectId}/activity`, { headers: authHeaders }),
      { params: Promise.resolve({ id: projectId }) },
    );
    assert.equal(actRes.status, 200);

    // 18. Generate Report
    const repRes = await reportPost(
      new NextRequest("http://localhost:3000/api/reports", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          title: "Smart Irrigation Architecture Report",
          projectId,
          summary: execJson.final_solution,
          sections: [
            { title: "Problem & Domain", content: problemText },
            { title: "Recommended Solution", content: execJson.final_solution },
          ],
        }),
      }),
    );
    assert.equal(repRes.status, 201);
    const repJson = (await repRes.json()) as { success: boolean; data: { id: string } };
    reportId = repJson.data.id;

    // 19. Export Report as PDF
    const pdfRes = await reportExportGet(
      new NextRequest(`http://localhost:3000/api/reports/${reportId}/export?format=pdf`, {
        headers: authHeaders,
      }),
      { params: Promise.resolve({ id: reportId }) },
    );
    assert.equal(pdfRes.status, 200);
    assert.ok(pdfRes.headers.get("content-type")?.includes("application/pdf"));
    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(pdfBytes.subarray(0, 5).toString("ascii"), "%PDF-");

    // 20. Reopen Project and continue Conversation
    const reopenedProj = await projectDetailGet(
      new NextRequest(`http://localhost:3000/api/projects/${projectId}`, { headers: authHeaders }),
      { params: Promise.resolve({ id: projectId }) },
    );
    assert.equal(reopenedProj.status, 200);

    const convRes = await convPost(
      new NextRequest("http://localhost:3000/api/conversations", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ title: "Smart Irrigation Follow-up", projectId }),
      }),
    );
    assert.equal(convRes.status, 201);
    const convJson = (await convRes.json()) as { data: { id: string } };
    conversationId = convJson.data.id;

    const addMsgRes = await msgPost(
      new NextRequest(`http://localhost:3000/api/conversations/${conversationId}/messages`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          role: "user",
          content: "What battery capacity should we pair with the solar panel?",
        }),
      }),
      { params: Promise.resolve({ id: conversationId }) },
    );
    assert.equal(addMsgRes.status, 201);

    const listMsgRes = await msgGet(
      new NextRequest(`http://localhost:3000/api/conversations/${conversationId}/messages`, {
        headers: authHeaders,
      }),
      { params: Promise.resolve({ id: conversationId }) },
    );
    assert.equal(listMsgRes.status, 200);
    const listMsgJson = (await listMsgRes.json()) as { data: Array<{ content: string }> };
    assert.equal(listMsgJson.data.length, 1);
  });

  it("handles failure modes cleanly: expired session, invalid upload, cyclic workflow, and offline core-api", async () => {
    const { signToken } = await import("../../apps/web/lib/auth");
    const { GET: projectsGet } = await import("../../apps/web/app/api/projects/route");
    const { POST: uploadPost } = await import("../../apps/web/app/api/storage/upload/route");
    const { POST: validateWorkflowPost } = await import("../../apps/web/app/api/workflows/validate/route");
    const { POST: orchActionPost } = await import("../../apps/web/app/api/orchestration/[action]/route");

    // Failure A: Expired session JWT -> 401
    const expiredJwt = await signToken(
      { sub: userId || "usr_expired", email, name: "Expired", role: "MEMBER", orgId: orgId || "org_1" },
      -60,
    );
    const expiredRes = await projectsGet(
      new NextRequest("http://localhost:3000/api/projects", {
        headers: { Authorization: `Bearer ${expiredJwt}` },
      }),
    );
    assert.equal(expiredRes.status, 401);

    const validHeaders = { Authorization: `Bearer ${accessToken}` };

    // Failure B: Invalid uploaded document (.exe) -> 400
    const fd = new FormData();
    fd.append("file", new Blob(["MZ-invalid-binary"], { type: "application/x-msdownload" }), "malware.exe");
    const uploadRes = await uploadPost(
      new NextRequest("http://localhost:3000/api/storage/upload", {
        method: "POST",
        headers: validHeaders,
        body: fd,
      }),
    );
    assert.ok(uploadRes.status >= 400 && uploadRes.status < 500);

    // Failure C: Workflow validation failure (cyclic DAG) -> success: false & valid: false
    const cycleRes = await validateWorkflowPost(
      new NextRequest("http://localhost:3000/api/workflows/validate", {
        method: "POST",
        headers: { ...validHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          nodes: [
            { id: "a", type: "agent", label: "Node A" },
            { id: "b", type: "agent", label: "Node B" },
          ],
          edges: [
            { id: "e1", source: "a", target: "b" },
            { id: "e2", source: "b", target: "a" },
          ],
        }),
      }),
    );
    assert.equal(cycleRes.status, 200);
    const cycleJson = (await cycleRes.json()) as { success: boolean; data: { valid: boolean } };
    assert.equal(cycleJson.success, false);
    assert.equal(cycleJson.data.valid, false);

    // Failure D: Network interruption / core-api unreachable -> 503
    const savedCore = process.env.CORE_API_URL;
    process.env.CORE_API_URL = "http://127.0.0.1:59998";
    try {
      const offlineRes = await orchActionPost(
        new NextRequest("http://localhost:3000/api/orchestration/plan", {
          method: "POST",
          headers: { ...validHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({ problem: "Design a resilient offline-first edge sensor pipeline." }),
        }),
        { params: Promise.resolve({ action: "plan" }) },
      );
      assert.equal(offlineRes.status, 503);
    } finally {
      process.env.CORE_API_URL = savedCore;
    }
  });
});
