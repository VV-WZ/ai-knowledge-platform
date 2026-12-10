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

export type ExtractedPage = { page: number; text: string };

export type PdfExtraction = {
  pages: ExtractedPage[];
  pageTotal: number;
  characters: number;
  truncated: boolean;
  extractorVersion: string;
};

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
