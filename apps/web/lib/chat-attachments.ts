import crypto from "node:crypto";
import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { prisma } from "@/lib/prisma";
import { getMimeCategory } from "@/lib/storage";

export interface ChatAttachmentInput {
  id?: string;
  name: string;
  mimeType?: string;
  sizeBytes?: number;
  excerpt?: string;
  storageUrl?: string;
}

export interface ChatAttachmentMeta {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  category: string;
  excerpt: string;
  tokenEstimate: number;
  truncated: boolean;
  storageUrl?: string;
}

const UPLOAD_DIR = process.env.UPLOAD_DIR ?? "./uploads";
const MAX_CHAT_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_EXCERPT_CHARS = 12_000;

const TEXT_EXTENSIONS = new Set([
  ".txt", ".md", ".markdown", ".csv", ".tsv", ".json", ".yaml", ".yml",
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".sql", ".html",
  ".htm", ".xml", ".css", ".scss", ".env", ".log", ".sh", ".ps1", ".dart",
  ".java", ".go", ".rs", ".c", ".cpp", ".h", ".toml", ".ini",
]);

function normalizeTextExcerpt(raw: string): { excerpt: string; truncated: boolean } {
  const cleaned = raw.replace(/\u0000/g, "").replace(/\r\n/g, "\n").trim();
  if (cleaned.length <= MAX_EXCERPT_CHARS) {
    return { excerpt: cleaned, truncated: false };
  }
  return {
    excerpt: `${cleaned.slice(0, MAX_EXCERPT_CHARS)}\n\n[Truncated after ${MAX_EXCERPT_CHARS} characters]`,
    truncated: true,
  };
}

export async function extractTextFromBuffer(
  buffer: Buffer,
  filename: string,
  mimeType: string,
): Promise<{ excerpt: string; truncated: boolean }> {
  const ext = path.extname(filename).toLowerCase();
  const mime = (mimeType || "").toLowerCase();

  try {
    if (ext === ".pdf" || mime === "application/pdf") {
      const pdfParseModule = await import("pdf-parse");
      const PDFParseCtor = (pdfParseModule as unknown as {
        PDFParse?: new (opts: { data: Uint8Array }) => { getText(): Promise<{ text?: string }> };
        default?: (buf: Buffer) => Promise<{ text?: string }>;
      });
      if (typeof PDFParseCtor.PDFParse === "function") {
        const parser = new PDFParseCtor.PDFParse({ data: new Uint8Array(buffer) });
        const result = await parser.getText();
        return normalizeTextExcerpt(result.text ?? "");
      }
      if (typeof PDFParseCtor.default === "function") {
        const result = await PDFParseCtor.default(buffer);
        return normalizeTextExcerpt(result.text ?? "");
      }
    }

    if (
      ext === ".docx" ||
      mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ) {
      const mammoth = await import("mammoth");
      const res = await mammoth.extractRawText({ buffer });
      return normalizeTextExcerpt(res.value ?? "");
    }
  } catch (err) {
    console.warn("[chat-attachments] Structured extraction fallback:", err);
  }

  if (
    TEXT_EXTENSIONS.has(ext) ||
    mime.startsWith("text/") ||
    mime === "application/json" ||
    mime === "application/xml" ||
    mime === "application/javascript"
  ) {
    return normalizeTextExcerpt(buffer.toString("utf8"));
  }

  if (mime.startsWith("image/")) {
    return {
      excerpt: `[Image attachment: ${filename} (${mime}, ${buffer.length} bytes)]`,
      truncated: false,
    };
  }

  // Fallback check if buffer looks like valid printable UTF-8 text
  const utf8Sample = buffer.slice(0, 4096).toString("utf8");
  if (/^[\x09\x0A\x0D\x20-\x7E\u00A0-\uFFFF]*$/.test(utf8Sample)) {
    return normalizeTextExcerpt(buffer.toString("utf8"));
  }

  return {
    excerpt: `[Binary attachment: ${filename} (${mime || "application/octet-stream"}, ${buffer.length} bytes)]`,
    truncated: false,
  };
}

export async function extractAndStoreAttachment(params: {
  filename: string;
  mimeType: string;
  buffer: Buffer;
  userId: string;
  organizationId: string;
}): Promise<ChatAttachmentMeta> {
  const safeName = path.basename(params.filename || "attachment.txt").replace(/[^\w.\-() ]+/g, "_");
  if (params.buffer.length === 0) {
    throw new Error("Attachment file is empty.");
  }
  if (params.buffer.length > MAX_CHAT_ATTACHMENT_BYTES) {
    throw new Error(`Attachment exceeds maximum size of ${MAX_CHAT_ATTACHMENT_BYTES / (1024 * 1024)} MB.`);
  }

  const checksum = crypto.createHash("sha256").update(params.buffer).digest("hex");
  const ext = path.extname(safeName) || ".bin";
  const storedName = `${checksum}${ext}`;
  const chatDir = path.join(UPLOAD_DIR, params.organizationId, "chat");
  await mkdir(chatDir, { recursive: true });
  await writeFile(path.join(chatDir, storedName), params.buffer);

  const storageUrl = `/uploads/${params.organizationId}/chat/${storedName}`;
  const mime = params.mimeType || "application/octet-stream";
  const category = getMimeCategory(mime);
  const { excerpt, truncated } = await extractTextFromBuffer(params.buffer, safeName, mime);

  const fileRecord = await prisma.storageFile.create({
    data: {
      name: safeName,
      originalName: safeName,
      mimeType: mime,
      category,
      sizeBytes: BigInt(params.buffer.length),
      storageUrl,
      checksum,
      folderPath: "/chat-attachments",
      virusScanStatus: "CLEAN",
      tags: ["chat-attachment"],
      aiKeywords: [],
      aiExtractedText: excerpt || null,
      organizationId: params.organizationId,
      uploadedById: params.userId,
    },
    select: { id: true },
  });

  return {
    id: fileRecord.id,
    name: safeName,
    mimeType: mime,
    sizeBytes: params.buffer.length,
    category,
    excerpt,
    tokenEstimate: Math.max(1, Math.ceil(excerpt.length / 4)),
    truncated,
    storageUrl,
  };
}

export async function resolveAttachmentContext(
  rawAttachments: ChatAttachmentInput[] | undefined,
  organizationId: string,
): Promise<ChatAttachmentMeta[]> {
  if (!rawAttachments?.length) return [];

  const ids = rawAttachments.map((a) => a.id).filter((id): id is string => Boolean(id));
  const storedFiles = ids.length
    ? await prisma.storageFile.findMany({
        where: { id: { in: ids }, organizationId, isTrashed: false },
        select: {
          id: true,
          name: true,
          mimeType: true,
          category: true,
          sizeBytes: true,
          aiExtractedText: true,
          storageUrl: true,
        },
      })
    : [];

  const fileMap = new Map(storedFiles.map((f) => [f.id, f]));
  const resolved: ChatAttachmentMeta[] = [];

  for (const item of rawAttachments.slice(0, 6)) {
    const dbFile = item.id ? fileMap.get(item.id) : undefined;
    const rawExcerpt = item.excerpt?.trim() || dbFile?.aiExtractedText?.trim() || "";
    const { excerpt, truncated } = normalizeTextExcerpt(
      rawExcerpt || `[Attached file: ${dbFile?.name ?? item.name}]`,
    );
    resolved.push({
      id: dbFile?.id ?? item.id ?? `att_${resolved.length + 1}`,
      name: dbFile?.name ?? item.name,
      mimeType: dbFile?.mimeType ?? item.mimeType ?? "text/plain",
      sizeBytes: Number(dbFile?.sizeBytes ?? item.sizeBytes ?? excerpt.length),
      category: dbFile?.category ?? getMimeCategory(item.mimeType ?? "text/plain"),
      excerpt,
      tokenEstimate: Math.max(1, Math.ceil(excerpt.length / 4)),
      truncated,
      storageUrl: dbFile?.storageUrl ?? item.storageUrl,
    });
  }

  return resolved;
}
