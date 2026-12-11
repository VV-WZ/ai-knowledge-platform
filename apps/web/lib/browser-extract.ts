"use client";

/**
 * Browser-side helpers for direct uploads and PDF text extraction.
 *
 * The contest build has no Python parser, so PDF text is extracted with
 * pdf.js in the browser. Only the first `MAX_PDF_PAGES` pages are read; the
 * page count, character count and truncation flag are sent to the server so
 * the stored state reflects exactly what was extracted.
 */

export const MAX_PDF_PAGES = 10;

/** Plain-text sources are paginated so the reader has pages to page through. */
export const MAX_TEXT_CHARS_PER_PAGE = 3000;

/**
 * Only the head of a large text file is read: the server rejects extracted
 * text above 2 MB, and a 25 MB file read whole would waste browser memory.
 */
const TEXT_READ_LIMIT_BYTES = 600_000;

export type ExtractedPage = { page: number; text: string };

export type PdfExtraction = {
  pages: ExtractedPage[];
  pageTotal: number;
  characters: number;
  truncated: boolean;
  extractorVersion: string;
};

export type SourceKind = "pdf" | "text";

/** Mirrors the server's accepted formats; office files have no extractor. */
export function sourceKindFor(file: File): SourceKind | null {
  const name = file.name.toLowerCase();
  const type = (file.type || "").toLowerCase();
  if (type.includes("pdf") || name.endsWith(".pdf")) {
    return "pdf";
  }
  if (type.startsWith("text/") || name.endsWith(".txt") || name.endsWith(".md") || name.endsWith(".markdown")) {
    return "text";
  }
  return null;
}

export async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function textFromItems(items: unknown[]): string {
  let text = "";
  let lastY: number | null = null;
  for (const raw of items) {
    if (typeof raw !== "object" || raw === null || !("str" in raw)) {
      continue;
    }
    const item = raw as { str: string; transform?: number[]; hasEOL?: boolean };
    const value = item.str ?? "";
    const y = Array.isArray(item.transform) ? item.transform[5] : undefined;
    if (lastY !== null && typeof y === "number" && Math.abs(y - lastY) > 2 && text) {
      text += "\n";
    } else if (text && !text.endsWith(" ") && !text.endsWith("\n")) {
      text += " ";
    }
    text += value;
    if (typeof y === "number") {
      lastY = y;
    }
    if (item.hasEOL) {
      text += "\n";
      lastY = null;
    }
  }
  return text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export async function extractPdfText(
  file: File,
  maxPages = MAX_PDF_PAGES,
): Promise<PdfExtraction> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  try {
    const pageTotal = doc.numPages;
    const limit = Math.min(pageTotal, Math.max(1, maxPages));
    const pages: ExtractedPage[] = [];
    for (let pageNumber = 1; pageNumber <= limit; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push({ page: pageNumber, text: textFromItems(content.items) });
      page.cleanup();
    }
    const characters = pages.reduce((sum, page) => sum + page.text.length, 0);
    return {
      pages,
      pageTotal,
      characters,
      truncated: limit < pageTotal,
      extractorVersion: pdfjs.version,
    };
  } finally {
    await doc.destroy();
  }
}

/**
 * Reads TXT / Markdown in the browser and splits it into reader-sized pages.
 * Splitting on a blank line when one is close to the limit keeps paragraphs
 * intact; the reported truncation flag is what the server stores, so a large
 * file never looks fully parsed when only its head was read.
 */
export async function extractPlainText(
  file: File,
  maxPages = MAX_PDF_PAGES,
): Promise<PdfExtraction> {
  const slice = file.slice(0, TEXT_READ_LIMIT_BYTES);
  const raw = await slice.text();
  const normalized = raw.replace(/\r\n?/g, "\n").trim();
  const pages: ExtractedPage[] = [];
  let cursor = 0;
  while (cursor < normalized.length && pages.length < maxPages) {
    let end = Math.min(cursor + MAX_TEXT_CHARS_PER_PAGE, normalized.length);
    if (end < normalized.length) {
      const boundary = normalized.lastIndexOf("\n\n", end);
      if (boundary > cursor + MAX_TEXT_CHARS_PER_PAGE / 2) {
        end = boundary;
      }
    }
    const text = normalized.slice(cursor, end).trim();
    if (text) {
      pages.push({ page: pages.length + 1, text });
    }
    cursor = end;
  }
  const characters = pages.reduce((sum, page) => sum + page.text.length, 0);
  return {
    pages,
    pageTotal: pages.length,
    characters,
    truncated: cursor < normalized.length || file.size > TEXT_READ_LIMIT_BYTES,
    extractorVersion: "text-utf8",
  };
}
