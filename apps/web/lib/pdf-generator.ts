/**
 * Lightweight, standards-compliant PDF 1.4 generator for NEXUS AI Reports.
 * Produces real multi-page application/pdf binary buffers without external binaries.
 */

export interface PdfReportMetric {
  label: string;
  value: string;
  trend?: string;
}

export interface PdfReportSection {
  heading: string;
  content: string;
  metrics?: PdfReportMetric[];
}

export interface PdfReportInput {
  title: string;
  type: string;
  status: string;
  version: number;
  author: string;
  createdAt: string;
  projectName?: string | null;
  tags?: string[];
  summary: string;
  sections: PdfReportSection[];
  contentMarkdown?: string;
}

interface PdfLine {
  text: string;
  size: number;
  bold: boolean;
  spacingAfter: number;
}

function toAsciiSafe(input: string): string {
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2022/g, "*")
    .replace(/[^\x20-\x7E]/g, " ");
}

function escapePdfText(text: string): string {
  return toAsciiSafe(text)
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = toAsciiSafe(text).replace(/\r\n/g, "\n");
  const out: string[] = [];
  for (const para of clean.split("\n")) {
    const trimmed = para.trim();
    if (!trimmed) {
      out.push("");
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = "";
    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= maxChars) {
        current += ` ${word}`;
      } else {
        out.push(current);
        current = word;
      }
    }
    if (current) out.push(current);
  }
  return out.length > 0 ? out : [""];
}

function buildReportLines(report: PdfReportInput): PdfLine[] {
  const lines: PdfLine[] = [];

  lines.push({ text: "NEXUS AI INTELLIGENCE REPORT", size: 10, bold: true, spacingAfter: 4 });
  for (const l of wrapText(report.title, 62)) {
    lines.push({ text: l, size: 16, bold: true, spacingAfter: 4 });
  }
  lines.push({
    text: `Type: ${report.type} | Status: ${report.status} | Version: v${report.version}`,
    size: 9.5,
    bold: false,
    spacingAfter: 3,
  });
  lines.push({
    text: `Author: ${report.author} | Date: ${report.createdAt}${report.projectName ? ` | Project: ${report.projectName}` : ""}`,
    size: 9.5,
    bold: false,
    spacingAfter: 4,
  });
  if (report.tags && report.tags.length > 0) {
    lines.push({ text: `Tags: ${report.tags.join(", ")}`, size: 9, bold: false, spacingAfter: 8 });
  } else {
    lines.push({ text: "", size: 9, bold: false, spacingAfter: 6 });
  }

  if (report.summary.trim()) {
    lines.push({ text: "Executive Summary", size: 12, bold: true, spacingAfter: 4 });
    for (const l of wrapText(report.summary, 86)) {
      lines.push({ text: l, size: 10, bold: false, spacingAfter: 3 });
    }
    lines.push({ text: "", size: 10, bold: false, spacingAfter: 6 });
  }

  if (report.sections.length > 0) {
    for (const sec of report.sections) {
      lines.push({ text: sec.heading || "Section", size: 12, bold: true, spacingAfter: 4 });
      for (const l of wrapText(sec.content || "", 86)) {
        lines.push({ text: l, size: 10, bold: false, spacingAfter: 3 });
      }
      if (sec.metrics && sec.metrics.length > 0) {
        lines.push({ text: "Key Metrics:", size: 10, bold: true, spacingAfter: 2 });
        for (const m of sec.metrics) {
          const line = `  * ${m.label}: ${m.value}${m.trend ? ` (${m.trend})` : ""}`;
          for (const wl of wrapText(line, 84)) {
            lines.push({ text: wl, size: 9.5, bold: false, spacingAfter: 2 });
          }
        }
      }
      lines.push({ text: "", size: 10, bold: false, spacingAfter: 6 });
    }
  } else if (report.contentMarkdown?.trim()) {
    lines.push({ text: "Report Content", size: 12, bold: true, spacingAfter: 4 });
    for (const l of wrapText(report.contentMarkdown, 86)) {
      lines.push({ text: l, size: 10, bold: false, spacingAfter: 3 });
    }
  }

  return lines;
}

export function generateReportPdfBuffer(report: PdfReportInput): Buffer {
  const lines = buildReportLines(report);
  const pageWidth = 612;
  const pageHeight = 792;
  const marginX = 52;
  const topY = 742;
  const bottomY = 54;

  // Paginate lines onto US Letter pages
  const pages: string[] = [];
  let currentCmds: string[] = [];
  let y = topY;

  const flushPage = (pageNum: number) => {
    currentCmds.push(
      `BT /F1 8 Tf ${marginX} 28 Td (${escapePdfText(`NEXUS AI Report | Page ${pageNum}`)}) Tj ET`,
    );
    pages.push(currentCmds.join("\n"));
    currentCmds = [];
    y = topY;
  };

  for (const line of lines) {
    const lineHeight = line.size + line.spacingAfter;
    if (y - lineHeight < bottomY && currentCmds.length > 0) {
      flushPage(pages.length + 1);
    }
    if (line.text) {
      const font = line.bold ? "/F2" : "/F1";
      currentCmds.push(
        `BT ${font} ${line.size} Tf ${marginX} ${y.toFixed(1)} Td (${escapePdfText(line.text)}) Tj ET`,
      );
    }
    y -= lineHeight;
  }
  if (currentCmds.length > 0 || pages.length === 0) {
    flushPage(pages.length + 1);
  }

  // Assemble PDF object table:
  // 1 = Catalog, 2 = Pages, 3 = Regular Font, 4 = Bold Font, then 2 objects per page (Page, Content stream)
  const objects: string[] = [];
  const pageObjIds: number[] = [];

  objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objects.push(""); // Placeholder for obj 2 (Pages)
  objects.push(
    "3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  );
  objects.push(
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
  );

  for (let i = 0; i < pages.length; i++) {
    const pageObjId = 5 + i * 2;
    const streamObjId = pageObjId + 1;
    const streamContent = pages[i];
    const byteLen = Buffer.byteLength(streamContent, "latin1");
    pageObjIds.push(pageObjId);

    objects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${streamObjId} 0 R >>\nendobj\n`,
    );
    objects.push(
      `${streamObjId} 0 obj\n<< /Length ${byteLen} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    );
  }

  objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageObjIds.length} >>\nendobj\n`;

  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1")];
  const offsets: number[] = [0];
  let cursor = chunks[0].length;

  for (const obj of objects) {
    offsets.push(cursor);
    const buf = Buffer.from(obj, "latin1");
    chunks.push(buf);
    cursor += buf.length;
  }

  const xrefOffset = cursor;
  const xrefLines = [
    "xref",
    `0 ${objects.length + 1}`,
    "0000000000 65535 f ",
    ...offsets.slice(1).map((off) => `${String(off).padStart(10, "0")} 00000 n `),
    "trailer",
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    "startxref",
    `${xrefOffset}`,
    "%%EOF\n",
  ];
  chunks.push(Buffer.from(xrefLines.join("\n"), "latin1"));

  return Buffer.concat(chunks);
}
