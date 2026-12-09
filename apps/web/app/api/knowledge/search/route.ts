import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { apiError } from "@/lib/api-response";
import { proxyToUpstream, resolveRequestId } from "@/lib/backend-client";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const body = (await req.json().catch(() => null)) as { query?: string; topK?: number } | null;
  const query = body?.query?.trim();
  if (!query) {
    return apiError("query is required", 400, undefined, { requestId, code: "VALIDATION_ERROR" });
  }

  const topK = Math.min(Math.max(body?.topK ?? 5, 1), 20);
  return proxyToUpstream({
    service: "ai-service",
    path: "/api/v1/vector-search/search",
    req,
    user: auth.user,
    method: "POST",
    body: {
      collection: `nexus_docs_${auth.user.orgId}`,
      query,
      top_k: topK,
      filters: { organizationId: auth.user.orgId },
    },
    timeoutMs: 30_000,
    requestId,
  });
}
