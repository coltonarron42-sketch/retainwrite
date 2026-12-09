// Server-side PDF text for flow-check source matching (Node / Vercel).

const MAX_PAGES = 18;

export async function extractPdfTextServer(bytes: Uint8Array): Promise<string | null> {
  try {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const doc = await pdfjs.getDocument({
      data: bytes,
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
  } catch {
    return null;
  }
}