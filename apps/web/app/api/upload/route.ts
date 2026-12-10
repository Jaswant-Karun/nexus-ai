import { NextRequest } from "next/server";
import { POST as knowledgePost } from "@/app/api/knowledge/route";

export const runtime = "nodejs";

/**
 * Unified upload endpoint delegating directly to the canonical Document Intelligence pipeline.
 */
export async function POST(request: NextRequest) {
  return knowledgePost(request);
}
