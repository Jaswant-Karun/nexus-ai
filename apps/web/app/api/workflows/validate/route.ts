export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import {
  normalizeDagEdges,
  normalizeDagNodes,
  validateAgainstSchema,
  validateWorkflowDag,
  type WorkflowFieldSchema,
} from "@/lib/workflow-schemas";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const body = (await req.json().catch(() => ({}))) as {
      nodes?: unknown[];
      edges?: unknown[];
      inputSchema?: WorkflowFieldSchema | null;
      sampleInput?: unknown;
    };

    const nodes = normalizeDagNodes(body.nodes ?? []);
    const edges = normalizeDagEdges(body.edges ?? []);
    const dag = validateWorkflowDag(nodes, edges);

    const inputCheck =
      body.sampleInput !== undefined
        ? validateAgainstSchema(body.sampleInput, body.inputSchema, "input")
        : { valid: true, errors: [] };

    return NextResponse.json({
      success: dag.valid && inputCheck.valid,
      data: {
        ...dag,
        inputValidation: inputCheck,
      },
    });
  } catch (err) {
    console.error("[workflows validate POST]", err);
    return NextResponse.json({ success: false, error: "Invalid validation request" }, { status: 400 });
  }
}

