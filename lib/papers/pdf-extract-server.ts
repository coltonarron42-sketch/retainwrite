// Server-side PDF text for flow-check source matching (Node / Vercel).

import { createRequire } from "node:module";
import path from "node:path";

const MAX_PAGES = 18;

const require = createRequire(import.meta.url);

function pdfjsStandardFontDir(): string {
  const pkgDir = path.dirname(require.resolve("pdfjs-dist/package.json"));
  return `${path.join(pkgDir, "standard_fonts")}/`;
}

export async function extractPdfTextServer(bytes: Uint8Array): Promise<string | null> {
  try {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const doc = await pdfjs.getDocument({
      data: bytes,
      standardFontDataUrl: pdfjsStandardFontDir(),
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
    const name = err instanceof Error ? err.name : "Error";
    console.warn(`[pdf-extract-server] pdf_extract failed: ${name}`);
    return null;
  }
}