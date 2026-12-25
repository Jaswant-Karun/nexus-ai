import crypto from "node:crypto";
import path from "node:path";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { prisma } from "@/lib/prisma";
import { getMimeCategory } from "@/lib/storage";
import { chat as nexusComplete } from "@/lib/ai/nexus";

export const UPLOAD_DIR = process.env.UPLOAD_DIR ?? path.resolve(process.cwd(), "uploads");
export const MAX_DOCUMENT_BYTES = parseInt(
  process.env.MAX_DOCUMENT_BYTES ?? process.env.MAX_UPLOAD_SIZE_BYTES ?? String(25 * 1024 * 1024),
  10,
);
export const CHUNK_SIZE = 900;
export const CHUNK_OVERLAP = 120;

const ALLOWED_DOC_EXTENSIONS = new Set([".pdf", ".docx", ".txt", ".md", ".markdown", ".csv", ".json"]);
const ALLOWED_IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

const ALLOWED_DOC_MIMES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "text/markdown",
  "text/x-markdown",
  "text/csv",
  "application/csv",
  "application/json",
  "text/json",
  "application/octet-stream", // accepted only when extension is explicitly allowed and magic bytes pass
]);

const EXECUTABLE_EXTENSIONS = new Set([".exe", ".dll", ".bat", ".cmd", ".ps1", ".sh", ".msi", ".com", ".scr"]);

export interface DocumentValidationResult {
  valid: boolean;
  error?: string;
  extension: string;
  mimeType: string;
  isImage: boolean;
}

export interface SafeScanResult {
  status: "CLEAN" | "INFECTED";
  engine: string;
  findings: string[];
}

export interface ExtractedContentResult {
  text: string;
  cleanedText: string;
  ocrUsed: boolean;
  ocrEngine?: string;
  metadata: Record<string, unknown>;
}

export interface RetrievedChunkHit {
  chunkId: string;
  vectorId: string;
  documentId: string;
  storageFileId?: string | null;
  title: string;
  sourceUrl?: string | null;
  mimeType: string;
  chunkIndex: number;
  text: string;
  score: number;
  semanticScore: number;
  lexicalScore: number;
  rerankScore?: number;
  metadata: Record<string, unknown>;
}

export interface GroundedRagAnswer {
  query: string;
  answer: string;
  grounded: boolean;
  citations: RetrievedChunkHit[];
  modelUsed: string;
  providerUsed: string;
  retrievalMode: "hybrid" | "semantic" | "keyword";
  reranked: boolean;
}

export function deterministicVectorId(documentId: string, chunkIndex: number): string {
  const hash = crypto.createHash("sha256").update(`${documentId}:${chunkIndex}`).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-${(
    (parseInt(hash.slice(16, 18), 16) & 0x3f) |
    0x80
  )
    .toString(16)
    .padStart(2, "0")}${hash.slice(18, 20)}-${hash.slice(20, 32)}`;
}

export function normalizeMimeType(filename: string, providedMime?: string): string {
  const ext = path.extname(filename).toLowerCase();
  const raw = (providedMime ?? "").split(";")[0].trim().toLowerCase();
  if (raw && raw !== "application/octet-stream") return raw;
  switch (ext) {
    case ".pdf":
      return "application/pdf";
    case ".docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case ".md":
    case ".markdown":
      return "text/markdown";
    case ".csv":
      return "text/csv";
    case ".json":
      return "application/json";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    default:
      return "text/plain";
  }
}

export function validateUploadedDocument(
  filename: string,
  mimeType: string,
  buffer: Buffer,
  options?: { allowImagesForOcr?: boolean; maxBytes?: number },
): DocumentValidationResult {
  const safeName = path.basename(filename || "").trim();
  const ext = path.extname(safeName).toLowerCase();
  const normalizedMime = normalizeMimeType(safeName, mimeType);
  const maxBytes = options?.maxBytes ?? MAX_DOCUMENT_BYTES;
  const allowImages = options?.allowImagesForOcr ?? true;

  if (!safeName) {
    return { valid: false, error: "A valid file name is required.", extension: ext, mimeType: normalizedMime, isImage: false };
  }
  if (EXECUTABLE_EXTENSIONS.has(ext)) {
    return { valid: false, error: `Executable file type '${ext}' is blocked.`, extension: ext, mimeType: normalizedMime, isImage: false };
  }
  if (buffer.length === 0) {
    return { valid: false, error: "Uploaded file is empty (0 bytes).", extension: ext, mimeType: normalizedMime, isImage: false };
  }
  if (buffer.length > maxBytes) {
    return {
      valid: false,
      error: `File size ${(buffer.length / (1024 * 1024)).toFixed(2)} MB exceeds maximum allowed ${(maxBytes / (1024 * 1024)).toFixed(1)} MB.`,
      extension: ext,
      mimeType: normalizedMime,
      isImage: false,
    };
  }

  const isImage = ALLOWED_IMAGE_EXTENSIONS.has(ext) || normalizedMime.startsWith("image/");
  if (isImage) {
    if (!allowImages) {
      return { valid: false, error: "Image uploads are disabled on this endpoint.", extension: ext, mimeType: normalizedMime, isImage: true };
    }
    if (!ALLOWED_IMAGE_EXTENSIONS.has(ext) && !normalizedMime.startsWith("image/")) {
      return { valid: false, error: `Unsupported image format '${ext || normalizedMime}'.`, extension: ext, mimeType: normalizedMime, isImage: true };
    }
    return { valid: true, extension: ext, mimeType: normalizedMime, isImage: true };
  }

  if (!ALLOWED_DOC_EXTENSIONS.has(ext) && !ALLOWED_DOC_MIMES.has(normalizedMime)) {
    return {
      valid: false,
      error: `Unsupported document format '${ext || normalizedMime}'. Supported: PDF, DOCX, TXT, Markdown, CSV, JSON.`,
      extension: ext,
      mimeType: normalizedMime,
      isImage: false,
    };
  }

  // Magic-byte verification for binary containers
  if (ext === ".pdf" || normalizedMime === "application/pdf") {
    if (!buffer.subarray(0, 8).toString("latin1").includes("%PDF")) {
      return { valid: false, error: "Invalid PDF header (%PDF signature missing).", extension: ext, mimeType: normalizedMime, isImage: false };
    }
  } else if (ext === ".docx" || normalizedMime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    const isZip = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
    if (!isZip) {
      return { valid: false, error: "Invalid DOCX container (ZIP signature missing).", extension: ext, mimeType: normalizedMime, isImage: false };
    }
  } else if (ext === ".json" || normalizedMime === "application/json") {
    try {
      JSON.parse(buffer.toString("utf8"));
    } catch {
      return { valid: false, error: "Invalid JSON syntax.", extension: ext, mimeType: normalizedMime, isImage: false };
    }
  }

  return { valid: true, extension: ext, mimeType: normalizedMime, isImage: false };
}

export function scanUploadedBuffer(buffer: Buffer, filename: string, mimeType: string): SafeScanResult {
  const findings: string[] = [];
  const head = buffer.subarray(0, 4096);
  const fullLatin = buffer.subarray(0, Math.min(buffer.length, 512 * 1024)).toString("latin1");

  // Standard EICAR antivirus test pattern
  if (fullLatin.includes("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*")) {
    findings.push("EICAR test malware signature detected");
  }

  // Executable PE / ELF / Mach-O masquerading as a document
  if (head.length >= 2 && head[0] === 0x4d && head[1] === 0x5a) {
    findings.push("Windows PE executable header (MZ) disguised as document");
  }
  if (head.length >= 4 && head[0] === 0x7f && head[1] === 0x45 && head[2] === 0x4c && head[3] === 0x46) {
    findings.push("ELF binary executable header detected");
  }

  // Dangerous active JavaScript actions inside PDF or SVGs
  const lower = fullLatin.toLowerCase();
  if ((mimeType === "application/pdf" || filename.toLowerCase().endsWith(".pdf")) && /\/js\s+\(|\/javascript\s/i.test(lower)) {
    findings.push("Embedded PDF /JavaScript action detected");
  }
  if (mimeType.includes("svg") || filename.toLowerCase().endsWith(".svg")) {
    if (/<script[\s>]/i.test(lower)) {
      findings.push("Embedded <script> tag in SVG detected");
    }
  }

  return {
    status: findings.length > 0 ? "INFECTED" : "CLEAN",
    engine: "nexus-structural-scanner",
    findings,
  };
}

export function cleanText(raw: string): string {
  return raw
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function chunkText(content: string, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP): string[] {
  const cleaned = cleanText(content);
  if (!cleaned) return [];
  if (cleaned.length <= size) return [cleaned];

  const step = Math.max(100, size - overlap);
  const chunks: string[] = [];
  let cursor = 0;

  while (cursor < cleaned.length) {
    let end = Math.min(cleaned.length, cursor + size);
    if (end < cleaned.length) {
      const slice = cleaned.slice(cursor, end);
      const breakIdx = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("\n"));
      if (breakIdx > Math.floor(size * 0.55)) {
        end = cursor + breakIdx + 1;
      }
    }
    const piece = cleaned.slice(cursor, end).trim();
    if (piece) chunks.push(piece);
    if (end >= cleaned.length) break;
    cursor = Math.max(cursor + 1, end - overlap);
  }
  return chunks;
}

function flattenJsonToText(value: unknown, prefix = "", depth = 0): string[] {
  if (depth > 8) return [`${prefix}: [nested data]`];
  if (value === null || value === undefined) return [];
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return [`${prefix ? `${prefix}: ` : ""}${String(value)}`];
  }
  if (Array.isArray(value)) {
    const lines: string[] = [];
    for (let i = 0; i < Math.min(value.length, 500); i++) {
      lines.push(...flattenJsonToText(value[i], `${prefix}[${i}]`, depth + 1));
    }
    return lines;
  }
  if (typeof value === "object") {
    const lines: string[] = [];
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      lines.push(...flattenJsonToText(v, prefix ? `${prefix}.${k}` : k, depth + 1));
    }
    return lines;
  }
  return [];
}

function formatCsvToSearchableText(rawCsv: string): { text: string; rowCount: number; headers: string[] } {
  const lines = rawCsv.replace(/\r\n/g, "\n").split("\n").filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { text: "", rowCount: 0, headers: [] };

  const parseRow = (line: string): string[] => {
    const cells: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        cells.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  };

  const headers = parseRow(lines[0]);
  const formattedRows: string[] = [`Columns: ${headers.join(" | ")}`];
  for (let i = 1; i < lines.length; i++) {
    const vals = parseRow(lines[i]);
    const pairs = headers.map((h, idx) => `${h || `col_${idx + 1}`}: ${vals[idx] ?? ""}`);
    formattedRows.push(`Row ${i}: ${pairs.join("; ")}`);
  }
  return { text: formattedRows.join("\n"), rowCount: Math.max(0, lines.length - 1), headers };
}

async function callAiServiceOcr(buffer: Buffer, filename: string, mimeType: string): Promise<{ text: string; engine: string; ocrUsed: boolean; notes?: string }> {
  const aiUrl = (process.env.AI_SERVICE_URL ?? "http://127.0.0.1:8001").replace(/\/$/, "");
  try {
    const res = await fetch(`${aiUrl}/api/v1/vector-search/ocr`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename,
        mime_type: mimeType,
        content_base64: buffer.toString("base64"),
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.ok) {
      const payload = (await res.json()) as { text?: string; ocr_engine?: string; ocr_used?: boolean; notes?: string };
      return {
        text: payload.text ?? "",
        engine: payload.ocr_engine ?? "none",
        ocrUsed: Boolean(payload.ocr_used && payload.text?.trim()),
        notes: payload.notes,
      };
    }
  } catch {
    // AI service offline or OCR unconfigured
  }
  return { text: "", engine: "none", ocrUsed: false, notes: "OCR service unavailable or unconfigured." };
}

export async function extractDocumentContent(
  buffer: Buffer,
  filename: string,
  mimeType: string,
): Promise<ExtractedContentResult> {
  const ext = path.extname(filename).toLowerCase();
  const mime = normalizeMimeType(filename, mimeType);
  let rawText = "";
  let ocrUsed = false;
  let ocrEngine: string | undefined;
  const metadata: Record<string, unknown> = { format: ext.replace(".", "") || mime, filename, sizeBytes: buffer.length };

  if (mime === "application/pdf" || ext === ".pdf") {
    const pdfParseModule = await import("pdf-parse");
    const PDFParseCtor = (pdfParseModule as unknown as {
      PDFParse?: new (opts: { data: Uint8Array }) => {
        getText(): Promise<{ text?: string; total?: number; pages?: unknown[] }>;
        getInfo?: () => Promise<{ total?: number; info?: Record<string, unknown> }>;
        destroy?: () => Promise<void>;
      };
      default?: (buf: Buffer) => Promise<{ text?: string; numpages?: number; info?: Record<string, unknown> }>;
    });
    if (typeof PDFParseCtor.PDFParse === "function") {
      const parser = new PDFParseCtor.PDFParse({ data: new Uint8Array(buffer) });
      try {
        const res = await parser.getText();
        rawText = res.text ?? "";
        if (typeof parser.getInfo === "function") {
          const info = await parser.getInfo().catch(() => null);
          if (info?.total) metadata.pageCount = info.total;
          if (info?.info?.Title) metadata.pdfTitle = String(info.info.Title);
          if (info?.info?.Author) metadata.pdfAuthor = String(info.info.Author);
        }
        if (!metadata.pageCount && res.total) metadata.pageCount = res.total;
      } finally {
        if (typeof parser.destroy === "function") await parser.destroy();
      }
    } else if (typeof PDFParseCtor.default === "function") {
      const res = await PDFParseCtor.default(buffer);
      rawText = res.text ?? "";
      if (res.numpages) metadata.pageCount = res.numpages;
    }

    if (cleanText(rawText).length < 25) {
      metadata.scannedPdfDetected = true;
      if (process.env.ENABLE_OCR !== "false") {
        const ocr = await callAiServiceOcr(buffer, filename, mime);
        if (ocr.ocrUsed && ocr.text.trim()) {
          rawText = ocr.text;
          ocrUsed = true;
          ocrEngine = ocr.engine;
        } else if (ocr.notes) {
          metadata.ocrNote = ocr.notes;
        }
      }
    }
  } else if (
    mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    ext === ".docx"
  ) {
    const mammoth = await import("mammoth");
    const res = await mammoth.extractRawText({ buffer });
    rawText = res.value ?? "";
    metadata.messages = res.messages?.length ?? 0;
  } else if (mime === "text/csv" || ext === ".csv") {
    const parsed = formatCsvToSearchableText(buffer.toString("utf8"));
    rawText = parsed.text;
    metadata.rowCount = parsed.rowCount;
    metadata.headers = parsed.headers;
  } else if (mime === "application/json" || ext === ".json") {
    const parsed = JSON.parse(buffer.toString("utf8")) as unknown;
    rawText = flattenJsonToText(parsed).join("\n");
    metadata.jsonRootType = Array.isArray(parsed) ? "array" : typeof parsed;
  } else if (mime.startsWith("image/") || ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
    const ocr = await callAiServiceOcr(buffer, filename, mime);
    rawText = ocr.text;
    ocrUsed = ocr.ocrUsed;
    ocrEngine = ocr.engine;
    if (ocr.notes) metadata.ocrNote = ocr.notes;
  } else {
    rawText = buffer.toString("utf8");
    if (ext === ".md" || ext === ".markdown" || mime === "text/markdown") {
      metadata.headings = (rawText.match(/^#{1,6}\s+.+$/gm) ?? []).length;
    }
  }

  const cleanedText = cleanText(rawText);
  metadata.wordCount = cleanedText ? cleanedText.split(/\s+/).length : 0;
  metadata.characterCount = cleanedText.length;
  metadata.ocrUsed = ocrUsed;
  if (ocrEngine) metadata.ocrEngine = ocrEngine;

  return { text: rawText, cleanedText, ocrUsed, ocrEngine, metadata };
}

export async function resolveStorageDiskPath(organizationId: string, storageUrl: string): Promise<string> {
  const cleanUrl = storageUrl.replace(/^\/+/, "");
  const parts = cleanUrl.split("/");
  // Handle /uploads/{orgId}/chat/{file} vs /uploads/{orgId}/{file}
  const rel = parts[0] === "uploads" ? parts.slice(1).join(path.sep) : path.join(organizationId, path.basename(storageUrl));
  return path.join(UPLOAD_DIR, rel);
}

export async function indexChunksInQdrant(params: {
  organizationId: string;
  documentId: string;
  storageFileId?: string | null;
  title: string;
  sourceUrl?: string | null;
  mimeType: string;
  chunks: string[];
  vectorIds: string[];
  embedModel?: string;
}): Promise<{ indexed: number; modelUsed: string; providerUsed: string; dimensions: number }> {
  const aiUrl = (process.env.AI_SERVICE_URL ?? "http://127.0.0.1:8001").replace(/\/$/, "");
  const response = await fetch(`${aiUrl}/api/v1/vector-search/index`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      collection: `nexus_docs_${params.organizationId}`,
      documents: params.chunks,
      ids: params.vectorIds,
      embed_model: params.embedModel ?? "auto",
      metadata: params.chunks.map((_, index) => ({
        organizationId: params.organizationId,
        documentId: params.documentId,
        storageFileId: params.storageFileId ?? null,
        title: params.title,
        sourceUrl: params.sourceUrl ?? null,
        mimeType: params.mimeType,
        chunkIndex: index,
      })),
    }),
    signal: AbortSignal.timeout(45_000),
  });

  if (!response.ok) {
    const errPayload = (await response.json().catch(() => null)) as { error?: string; detail?: string } | null;
    throw new Error(errPayload?.error ?? errPayload?.detail ?? `Qdrant indexing failed (HTTP ${response.status})`);
  }

  const data = (await response.json()) as {
    indexed?: number;
    failed?: number;
    model_used?: string;
    provider_used?: string;
    dimensions?: number;
  };
  return {
    indexed: data.indexed ?? params.chunks.length,
    modelUsed: data.model_used ?? "auto",
    providerUsed: data.provider_used ?? "",
    dimensions: data.dimensions ?? 0,
  };
}

export async function ingestDocumentToPostgresAndQdrant(params: {
  documentId: string;
  organizationId: string;
  title: string;
  mimeType: string;
  buffer?: Buffer;
  rawText?: string;
  sourceUrl?: string | null;
  storageFileId?: string | null;
  checksum?: string;
}): Promise<{
  chunkCount: number;
  cleanedText: string;
  ocrUsed: boolean;
  metadata: Record<string, unknown>;
  vectorIds: string[];
  vectorStatus: "qdrant" | "postgres_only";
  vectorError?: string;
}> {
  await prisma.knowledgeDocument.update({
    where: { id: params.documentId },
    data: { status: "PROCESSING", errorMessage: null },
  });

  let extracted: ExtractedContentResult;
  if (params.rawText !== undefined) {
    const cleaned = cleanText(params.rawText);
    extracted = {
      text: params.rawText,
      cleanedText: cleaned,
      ocrUsed: false,
      metadata: {
        format: normalizeMimeType(params.title, params.mimeType),
        wordCount: cleaned ? cleaned.split(/\s+/).length : 0,
        characterCount: cleaned.length,
      },
    };
  } else if (params.buffer) {
    extracted = await extractDocumentContent(params.buffer, params.title, params.mimeType);
  } else {
    throw new Error("Either file buffer or rawText is required for ingestion.");
  }

  if (!extracted.cleanedText) {
    throw new Error(
      typeof extracted.metadata.ocrNote === "string"
        ? `No extractable text found (${extracted.metadata.ocrNote})`
        : "Document contains no extractable text.",
    );
  }

  const chunks = chunkText(extracted.cleanedText);
  const vectorIds = chunks.map((_, idx) => deterministicVectorId(params.documentId, idx));

  // Replace previous chunks transactionally inside PostgreSQL
  await prisma.$transaction([
    prisma.knowledgeChunk.deleteMany({ where: { documentId: params.documentId } }),
    prisma.knowledgeChunk.createMany({
      data: chunks.map((text, chunkIndex) => ({
        vectorId: vectorIds[chunkIndex],
        documentId: params.documentId,
        organizationId: params.organizationId,
        chunkIndex,
        text,
        tokenCount: Math.ceil(text.length / 4),
        metadata: {
          title: params.title,
          mimeType: params.mimeType,
          sourceUrl: params.sourceUrl ?? null,
        },
      })),
    }),
  ]);

  let vectorStatus: "qdrant" | "postgres_only" = "postgres_only";
  let vectorError: string | undefined;
  const mergedMeta: Record<string, unknown> = { ...extracted.metadata };

  try {
    const qRes = await indexChunksInQdrant({
      organizationId: params.organizationId,
      documentId: params.documentId,
      storageFileId: params.storageFileId,
      title: params.title,
      sourceUrl: params.sourceUrl,
      mimeType: params.mimeType,
      chunks,
      vectorIds,
    });
    vectorStatus = "qdrant";
    mergedMeta.vectorStore = "qdrant";
    mergedMeta.embedModel = qRes.modelUsed;
    mergedMeta.embedProvider = qRes.providerUsed;
    mergedMeta.dimensions = qRes.dimensions;
  } catch (err) {
    vectorError = err instanceof Error ? err.message : String(err);
    mergedMeta.vectorStore = "postgres_fallback";
    mergedMeta.vectorSyncError = vectorError;
  }

  const summaryPreview = extracted.cleanedText.slice(0, 320);
  if (params.storageFileId) {
    await prisma.storageFile.update({
      where: { id: params.storageFileId },
      data: {
        aiExtractedText: extracted.cleanedText,
        aiSummary: summaryPreview,
      },
    }).catch(() => undefined);
  }

  await prisma.knowledgeDocument.update({
    where: { id: params.documentId },
    data: {
      status: "INDEXED",
      chunkCount: chunks.length,
      sizeBytes: Buffer.byteLength(extracted.cleanedText, "utf8"),
      checksum: params.checksum ?? undefined,
      extractedText: extracted.cleanedText,
      ocrUsed: extracted.ocrUsed,
      metadata: mergedMeta as object,
      errorMessage: vectorError ? `Indexed in PostgreSQL; Qdrant sync pending (${vectorError})` : null,
      processedAt: new Date(),
    },
  });

  return {
    chunkCount: chunks.length,
    cleanedText: extracted.cleanedText,
    ocrUsed: extracted.ocrUsed,
    metadata: mergedMeta,
    vectorIds,
    vectorStatus,
    vectorError,
  };
}

export async function saveUploadedDocumentRecord(params: {
  filename: string;
  mimeType: string;
  buffer: Buffer;
  organizationId: string;
  userId: string;
  folderId?: string | null;
}) {
  const validation = validateUploadedDocument(params.filename, params.mimeType, params.buffer);
  if (!validation.valid) {
    throw new Error(validation.error ?? "Invalid upload");
  }

  const safeName = path.basename(params.filename).replace(/[^\w.\-() ]+/g, "_");
  const checksum = crypto.createHash("sha256").update(params.buffer).digest("hex");
  const storedName = `${checksum}${validation.extension || ".bin"}`;
  const orgDir = path.join(UPLOAD_DIR, params.organizationId);
  await mkdir(orgDir, { recursive: true });
  await writeFile(path.join(orgDir, storedName), params.buffer);

  const storageUrl = `/uploads/${params.organizationId}/${storedName}`;
  const category = getMimeCategory(validation.mimeType);

  let folderPath = "/";
  if (params.folderId) {
    const folder = await prisma.storageFolder.findFirst({
      where: { id: params.folderId, organizationId: params.organizationId },
    });
    if (folder) folderPath = folder.path;
  }

  const storageFile = await prisma.storageFile.create({
    data: {
      name: safeName,
      originalName: safeName,
      mimeType: validation.mimeType,
      category,
      sizeBytes: BigInt(params.buffer.length),
      storageUrl,
      checksum,
      folderId: params.folderId ?? null,
      folderPath,
      virusScanStatus: "PENDING",
      tags: [],
      aiKeywords: [],
      organizationId: params.organizationId,
      uploadedById: params.userId,
    },
  });

  const knowledgeDoc = await prisma.knowledgeDocument.create({
    data: {
      title: safeName,
      sourceUrl: storageUrl,
      mimeType: validation.mimeType,
      status: "PENDING",
      sizeBytes: params.buffer.length,
      checksum,
      storageFileId: storageFile.id,
      organizationId: params.organizationId,
      metadata: { category, folderPath, originalName: safeName },
    },
  });

  await prisma.aiProcessingJob.createMany({
    data: [
      { fileId: storageFile.id, jobType: "VIRUS_SCAN" },
      ...(validation.isImage
        ? [{ fileId: storageFile.id, jobType: "OCR" as const }]
        : [{ fileId: storageFile.id, jobType: "EXTRACT" as const }]),
      { fileId: storageFile.id, jobType: "EMBED" },
      { fileId: storageFile.id, jobType: "SUMMARIZE" },
    ],
  });

  return { storageFile, knowledgeDoc, validation };
}

export async function deleteVectorsFromQdrant(organizationId: string, documentId: string, vectorIds: string[]): Promise<void> {
  const aiUrl = (process.env.AI_SERVICE_URL ?? "http://127.0.0.1:8001").replace(/\/$/, "");
  try {
    await fetch(`${aiUrl}/api/v1/vector-search/delete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        collection: `nexus_docs_${organizationId}`,
        ids: vectorIds,
        filter_key: "documentId",
        filter_value: documentId,
      }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    // Non-fatal if Qdrant is offline; DB records are cleaned authoritatively
  }
}

export async function deleteKnowledgeDocumentWithCleanup(documentId: string, organizationId: string): Promise<boolean> {
  const doc = await prisma.knowledgeDocument.findFirst({
    where: { id: documentId, organizationId },
    include: {
      chunks: { select: { vectorId: true } },
      storageFile: { select: { id: true, storageUrl: true, organizationId: true } },
    },
  });
  if (!doc) return false;

  const vectorIds = doc.chunks.map((c) => c.vectorId);
  await deleteVectorsFromQdrant(organizationId, doc.id, vectorIds);

  await prisma.knowledgeChunk.deleteMany({ where: { documentId: doc.id } });
  await prisma.knowledgeDocument.delete({ where: { id: doc.id } });

  if (doc.storageFile) {
    const otherDocs = await prisma.knowledgeDocument.count({ where: { storageFileId: doc.storageFile.id } });
    if (otherDocs === 0) {
      await prisma.storageFile.delete({ where: { id: doc.storageFile.id } }).catch(() => undefined);
      const otherUrls = await prisma.storageFile.count({ where: { storageUrl: doc.storageFile.storageUrl } });
      if (otherUrls === 0) {
        const diskPath = await resolveStorageDiskPath(doc.storageFile.organizationId, doc.storageFile.storageUrl);
        await unlink(diskPath).catch(() => undefined);
      }
    }
  }
  return true;
}

function tokenizeQuery(text: string): string[] {
  const stop = new Set(["what", "when", "where", "which", "with", "from", "that", "this", "have", "does", "about", "into"]);
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 2 && !stop.has(w)),
    ),
  );
}

function lexicalScore(queryTerms: string[], passage: string): number {
  if (queryTerms.length === 0 || !passage) return 0;
  const lower = passage.toLowerCase();
  const docWords = new Set(lower.replace(/[^a-z0-9\s]/g, " ").split(/\s+/));
  let matched = 0;
  for (const term of queryTerms) {
    if (docWords.has(term) || lower.includes(term)) matched++;
  }
  return matched / queryTerms.length;
}

export async function searchKnowledgeDocuments(params: {
  query: string;
  organizationId: string;
  userId?: string;
  operation?: "search" | "qa" | "chat_retrieval";
  skipRagLog?: boolean;
  mode?: "hybrid" | "semantic" | "keyword";
  topK?: number;
  minScore?: number;
  rerank?: boolean;
}): Promise<{ hits: RetrievedChunkHit[]; modeUsed: "hybrid" | "semantic" | "keyword"; reranked: boolean }> {
  const startMs = Date.now();
  const query = params.query.trim();
  if (!query) return { hits: [], modeUsed: params.mode ?? "hybrid", reranked: false };

  const requestedMode = params.mode ?? "hybrid";
  const topK = Math.min(Math.max(params.topK ?? 6, 1), 25);
  const minScore = params.minScore ?? 0.14;
  const queryTerms = tokenizeQuery(query);

  const byVectorId = new Map<string, RetrievedChunkHit>();
  let usedVector = false;
  let reranked = false;

  const vectorPromise =
    requestedMode !== "keyword"
      ? (async () => {
          const aiUrl = (process.env.AI_SERVICE_URL ?? "http://127.0.0.1:8001").replace(/\/$/, "");
          const endpoint =
            requestedMode === "semantic"
              ? "/api/v1/vector-search/search"
              : "/api/v1/vector-search/hybrid-search";
          try {
            const res = await fetch(`${aiUrl}${endpoint}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                collection: `nexus_docs_${params.organizationId}`,
                query,
                top_k: topK * 2,
                filters: { organizationId: params.organizationId },
                score_threshold: requestedMode === "semantic" ? minScore : 0.0,
                embed_model: "auto",
                ...(requestedMode === "hybrid" ? { rerank: Boolean(params.rerank) } : {}),
              }),
              signal: AbortSignal.timeout(8_000),
            });
            if (!res.ok) return null;
            return (await res.json()) as {
              reranked?: boolean;
              hits?: Array<{ id?: string; score?: number; text?: string; metadata?: Record<string, unknown> }>;
            };
          } catch {
            return null;
          }
        })()
      : Promise.resolve(null);

  const dbPromise =
    requestedMode !== "semantic" && queryTerms.length > 0
      ? prisma.knowledgeChunk.findMany({
          where: {
            organizationId: params.organizationId,
            document: { status: "INDEXED" },
            OR: queryTerms.slice(0, 8).map((term) => ({
              text: { contains: term, mode: "insensitive" as const },
            })),
          },
          include: {
            document: {
              select: { id: true, title: true, sourceUrl: true, mimeType: true, storageFileId: true, metadata: true },
            },
          },
          take: Math.max(topK * 4, 24),
        })
      : Promise.resolve([]);

  const [vectorData, dbChunks] = await Promise.all([vectorPromise, dbPromise]);

  if (vectorData) {
    reranked = Boolean(vectorData.reranked);
    for (const h of vectorData.hits ?? []) {
      if (!h.text || !h.id) continue;
      const meta = h.metadata ?? {};
      const docId = String(meta.documentId ?? "");
      if (!docId) continue;
      usedVector = true;
      const sem = typeof meta.semantic_score === "number" ? meta.semantic_score : Number(h.score ?? 0);
      const lex = typeof meta.bm25_score === "number" ? meta.bm25_score : lexicalScore(queryTerms, h.text);
      byVectorId.set(h.id, {
        chunkId: h.id,
        vectorId: h.id,
        documentId: docId,
        storageFileId: meta.storageFileId ? String(meta.storageFileId) : null,
        title: String(meta.title ?? "Indexed Document"),
        sourceUrl: meta.sourceUrl ? String(meta.sourceUrl) : null,
        mimeType: String(meta.mimeType ?? "text/plain"),
        chunkIndex: Number(meta.chunkIndex ?? 0),
        text: h.text,
        score: Number(h.score ?? 0),
        semanticScore: Number(sem.toFixed(4)),
        lexicalScore: Number(lex.toFixed(4)),
        rerankScore: typeof meta.rerank_score === "number" ? meta.rerank_score : undefined,
        metadata: meta,
      });
    }
  }

  for (const c of dbChunks) {
    const lex = lexicalScore(queryTerms, c.text);
    const existing = byVectorId.get(c.vectorId);
    if (existing) {
      const blendedLex = Math.max(existing.lexicalScore, lex);
      existing.lexicalScore = Number(blendedLex.toFixed(4));
      existing.score = Number((0.65 * existing.semanticScore + 0.35 * blendedLex).toFixed(4));
    } else {
      byVectorId.set(c.vectorId, {
        chunkId: c.id,
        vectorId: c.vectorId,
        documentId: c.documentId,
        storageFileId: c.document.storageFileId,
        title: c.document.title,
        sourceUrl: c.document.sourceUrl,
        mimeType: c.document.mimeType,
        chunkIndex: c.chunkIndex,
        text: c.text,
        score: Number(lex.toFixed(4)),
        semanticScore: 0,
        lexicalScore: Number(lex.toFixed(4)),
        metadata: (c.metadata as Record<string, unknown>) ?? {},
      });
    }
  }

  let ranked = Array.from(byVectorId.values())
    .filter((hit) => hit.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK * 2);

  // Optional reranking step when vector service didn't already rerank
  if (params.rerank && !reranked && ranked.length > 1) {
    const aiUrl = (process.env.AI_SERVICE_URL ?? "http://127.0.0.1:8001").replace(/\/$/, "");
    const endpoint = process.env.COHERE_API_KEY?.trim() ? "/api/v1/reranking/cohere" : "/api/v1/reranking/cross-encoder";
    try {
      const rrRes = await fetch(`${aiUrl}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query,
          documents: ranked.map((r) => r.text),
          top_k: Math.min(topK, ranked.length),
        }),
        signal: AbortSignal.timeout(8_000),
      });
      if (rrRes.ok) {
        const rrData = (await rrRes.json()) as { results?: Array<{ index: number; relevance_score: number }> };
        if (Array.isArray(rrData.results) && rrData.results.length > 0) {
          ranked = rrData.results.map((r) => {
            const orig = ranked[r.index];
            const rScore = Number(r.relevance_score ?? orig.score);
            return {
              ...orig,
              rerankScore: Number(rScore.toFixed(4)),
              score: Number((0.5 * orig.score + 0.5 * rScore).toFixed(4)),
            };
          });
          reranked = true;
        }
      }
    } catch {
      // Keep original ranking
    }
  }

  const finalHits = ranked.slice(0, topK);
  const modeUsed: "hybrid" | "semantic" | "keyword" =
    requestedMode === "semantic" && !usedVector
      ? "keyword"
      : requestedMode === "hybrid" && !usedVector
        ? "keyword"
        : requestedMode;

  if (!params.skipRagLog && process.env.DATABASE_URL?.trim()) {
    await prisma.ragQueryLog
      .create({
        data: {
          organizationId: params.organizationId,
          userId: params.userId ?? null,
          operation: params.operation ?? "search",
          mode: modeUsed,
          query: query.slice(0, 1000),
          hitCount: finalHits.length,
          reranked,
          latencyMs: Math.max(0, Date.now() - startMs),
          status: finalHits.length > 0 ? "ok" : "no_hits",
        },
      })
      .catch(() => undefined);
  }

  return { hits: finalHits, modeUsed, reranked };
}

export async function answerKnowledgeQuestion(params: {
  query: string;
  organizationId: string;
  userId?: string;
  mode?: "hybrid" | "semantic" | "keyword";
  topK?: number;
  minScore?: number;
  rerank?: boolean;
  model?: string;
}): Promise<GroundedRagAnswer> {
  const qaStartMs = Date.now();
  const search = await searchKnowledgeDocuments({
    query: params.query,
    organizationId: params.organizationId,
    userId: params.userId,
    skipRagLog: true,
    mode: params.mode ?? "hybrid",
    topK: params.topK ?? 5,
    minScore: params.minScore ?? 0.2,
    rerank: params.rerank ?? true,
  });

  if (search.hits.length === 0) {
    if (process.env.DATABASE_URL?.trim()) {
      await prisma.ragQueryLog
        .create({
          data: {
            organizationId: params.organizationId,
            userId: params.userId ?? null,
            operation: "qa",
            mode: search.modeUsed,
            query: params.query.trim().slice(0, 1000),
            hitCount: 0,
            grounded: false,
            reranked: search.reranked,
            latencyMs: Math.max(0, Date.now() - qaStartMs),
            status: "no_hits",
          },
        })
        .catch(() => undefined);
    }
    return {
      query: params.query,
      answer: "No relevant documents matched your query in this organization's indexed knowledge base.",
      grounded: false,
      citations: [],
      modelUsed: "none",
      providerUsed: "none",
      retrievalMode: search.modeUsed,
      reranked: search.reranked,
    };
  }

  const evidenceBlock = search.hits
    .map((h, i) => `[${i + 1}] ${h.title} (chunk #${h.chunkIndex}, score ${h.score.toFixed(2)}):\n${h.text}`)
    .join("\n\n");

  const llm = await nexusComplete({
    model: params.model ?? "auto",
    temperature: 0.2,
    maxTokens: 900,
    usageContext: {
      organizationId: params.organizationId,
      userId: params.userId,
      source: "rag_qa",
      metadata: { mode: search.modeUsed, hitCount: search.hits.length },
    },
    messages: [
      {
        role: "system",
        content:
          "You are a precision document-grounded assistant. Answer ONLY using the numbered evidence passages below. " +
          "Cite facts inline with [1], [2], etc. Do NOT invent numbers, APIs, or citations that are not in the passages.",
      },
      {
        role: "user",
        content: `Question: ${params.query}\n\nVerified Evidence Passages:\n${evidenceBlock}`,
      },
    ],
  });

  const answerText = llm.content.trim();
  const citedIndices = Array.from(answerText.matchAll(/\[(\d+)\]/g))
    .map((m) => parseInt(m[1], 10))
    .filter((idx) => idx >= 1 && idx <= search.hits.length);
  const uniqueCited = Array.from(new Set(citedIndices));
  const usedCitations =
    uniqueCited.length > 0 ? uniqueCited.map((idx) => search.hits[idx - 1]) : search.hits.slice(0, Math.min(3, search.hits.length));

  if (process.env.DATABASE_URL?.trim()) {
    await prisma.ragQueryLog
      .create({
        data: {
          organizationId: params.organizationId,
          userId: params.userId ?? null,
          operation: "qa",
          mode: search.modeUsed,
          query: params.query.trim().slice(0, 1000),
          hitCount: search.hits.length,
          grounded: true,
          reranked: search.reranked,
          latencyMs: Math.max(0, Date.now() - qaStartMs),
          modelUsed: llm.model,
          providerUsed: llm.provider,
          status: "ok",
        },
      })
      .catch(() => undefined);
  }

  return {
    query: params.query,
    answer: answerText,
    grounded: true,
    citations: usedCitations,
    modelUsed: llm.model,
    providerUsed: llm.provider,
    retrievalMode: search.modeUsed,
    reranked: search.reranked,
  };
}
