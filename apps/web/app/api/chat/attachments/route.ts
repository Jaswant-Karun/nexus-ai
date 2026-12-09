import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { extractAndStoreAttachment } from "@/lib/chat-attachments";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const user = auth.user;

  try {
    const contentType = req.headers.get("content-type") ?? "";
    let filename = "";
    let mimeType = "text/plain";
    let buffer: Buffer;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json(
          { success: false, error: "A file field is required." },
          { status: 400 },
        );
      }
      filename = file.name;
      mimeType = file.type || "application/octet-stream";
      buffer = Buffer.from(await file.arrayBuffer());
    } else {
      const body = (await req.json().catch(() => null)) as {
        name?: string;
        mimeType?: string;
        contentBase64?: string;
        textContent?: string;
      } | null;

      if (!body?.name?.trim()) {
        return NextResponse.json(
          { success: false, error: "Attachment name is required." },
          { status: 400 },
        );
      }
      filename = body.name.trim();
      mimeType = body.mimeType?.trim() || "text/plain";

      if (typeof body.contentBase64 === "string" && body.contentBase64.length > 0) {
        const cleaned = body.contentBase64.includes(",")
          ? body.contentBase64.split(",").pop() ?? ""
          : body.contentBase64;
        buffer = Buffer.from(cleaned, "base64");
      } else if (typeof body.textContent === "string" && body.textContent.length > 0) {
        buffer = Buffer.from(body.textContent, "utf8");
      } else {
        return NextResponse.json(
          { success: false, error: "File bytes, textContent, or contentBase64 is required." },
          { status: 400 },
        );
      }
    }

    const attachment = await extractAndStoreAttachment({
      filename,
      mimeType,
      buffer,
      userId: user.sub,
      organizationId: user.orgId,
    });

    return NextResponse.json({ success: true, data: attachment }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to process attachment";
    const status = message.includes("exceeds") ? 413 : 400;
    return NextResponse.json({ success: false, error: message }, { status });
  }
}
