// Server-side PDF text for flow-check source matching (Node / Vercel).

import { existsSync } from "node:fs";
import path from "node:path";

const MAX_PAGES = 18;

/** Standard fonts directory for pdf.js on Vercel (never throws; null when absent). */
export function pdfjsStandardFontDir(): string | null {
  try {
    const dir = path.join(process.cwd(), "node_modules", "pdfjs-dist", "standard_fonts");
    if (!existsSync(dir)) return null;
    return `${dir}${path.sep}`;
  } catch {
    return null;
  }
}

export async function extractPdfTextServer(bytes: Uint8Array): Promise<string | null> {
  try {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const fontDir = pdfjsStandardFontDir();
    const doc = await pdfjs.getDocument({
      data: bytes,
      ...(fontDir ? { standardFontDataUrl: fontDir } : {}),
      useWorkerFetch: false,
      disableFontFace: true,
    }).promise;
    const parts: string[] = [];
    const limit = Math.min(doc.numPages, MAX_PAGES);
    for (let pageNum = 1; pageNum <= limit; pageNum += 1) {
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();
      const line = content.items
        .map((item) => ("str" in item ? String(item.str) : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (line) parts.push(line);
    }
    const text = parts.join(" ").replace(/\s+/g, " ").trim();
    return text || null;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error";
    console.warn(`[pdf-extract-server] pdf_extract failed: ${message}`);
    return null;
  }
}