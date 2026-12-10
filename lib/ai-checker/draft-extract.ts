/**
 * Browser-side draft extraction for the AI checker (paragraph breaks preserved).
 * Do not use the flattening server PDF extractor here.
 */

function decodeXmlEntities(text: string) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&");
}

const PDF_PARAGRAPH_GAP_FACTOR = 1.6;

type PdfTextLine = { text: string; y: number; lineHeight: number };

function pdfItemY(transform: number[] | undefined): number | null {
  if (!transform || transform.length < 6) return null;
  return transform[5]!;
}

function pdfItemLineHeight(transform: number[] | undefined): number {
  if (!transform?.length) return 12;
  return Math.max(Math.abs(transform[3] ?? 0), Math.abs(transform[0] ?? 0), 1);
}

/** Join PDF lines; a large vertical gap between baselines starts a new paragraph. */
export function joinPdfLinesPreservingParagraphs(lines: PdfTextLine[]): string {
  if (!lines.length) return "";
  const parts: string[] = [lines[0]!.text];
  for (let i = 1; i < lines.length; i++) {
    const prev = lines[i - 1]!;
    const cur = lines[i]!;
    const baselineGap = prev.y - cur.y;
    const normalGap = Math.max(prev.lineHeight, cur.lineHeight, 1);
    const separator = baselineGap > normalGap * PDF_PARAGRAPH_GAP_FACTOR ? "\n\n" : "\n";
    parts.push(separator, cur.text);
  }
  return parts.join("").trim();
}

export async function extractDocxText(bytes: Uint8Array): Promise<string> {
  const { strFromU8, unzipSync } = await import("fflate");
  const files = unzipSync(bytes, { filter: (entry) => entry.name === "word/document.xml" });
  const xml = files["word/document.xml"];
  if (!xml) {
    throw new Error("We couldn't read this Word file. Save it as .docx and try again.");
  }
  return decodeXmlEntities(
    strFromU8(xml)
      .replace(/<w:tab\/>/g, "\t")
      .replace(/<w:br[^>]*\/>/g, "\n")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function extractPdfTextClient(bytes: Uint8Array): Promise<string> {
  const pdfjs =
    typeof window === "undefined"
      ? await import("pdfjs-dist/legacy/build/pdf.mjs")
      : await import("pdfjs-dist");
  if (typeof window !== "undefined" && !pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
  }
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: bytes }).promise;
  } catch (err) {
    const name = (err as { name?: string })?.name ?? "";
    if (name === "PasswordException") {
      throw new Error("This PDF is password-protected. Export an unlocked copy, or paste the text.");
    }
    throw new Error("This PDF couldn't be opened. Try exporting it again, or paste the text.");
  }
  const pageTexts: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    let line = "";
    let lineY = 0;
    let lineHeight = 12;
    const lines: PdfTextLine[] = [];
    for (const item of content.items as { str?: string; hasEOL?: boolean; transform?: number[] }[]) {
      if (typeof item.str !== "string") continue;
      const y = pdfItemY(item.transform);
      const h = pdfItemLineHeight(item.transform);
      if (!line) {
        lineY = y ?? lineY;
        lineHeight = h;
      }
      line += item.str;
      lineHeight = Math.max(lineHeight, h);
      if (item.hasEOL) {
        lines.push({ text: line, y: y ?? lineY, lineHeight });
        line = "";
      }
    }
    if (line) lines.push({ text: line, y: lineY, lineHeight });
    pageTexts.push(joinPdfLinesPreservingParagraphs(lines));
  }
  const text = pageTexts.filter(Boolean).join("\n\n").trim();
  if (!text) {
    throw new Error("We couldn't find selectable text in this PDF. Paste the draft or use a text-based export.");
  }
  return text;
}

export async function extractDraftFile(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (name.endsWith(".pdf") || file.type === "application/pdf") {
    return extractPdfTextClient(bytes);
  }
  if (
    name.endsWith(".docx") ||
    file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return extractDocxText(bytes);
  }
  throw new Error("Upload a .docx or PDF, paste text, or paste a Google Docs link.");
}

export async function extractRubricFile(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".txt") || file.type.startsWith("text/")) {
    return file.text();
  }
  return extractDraftFile(file);
}