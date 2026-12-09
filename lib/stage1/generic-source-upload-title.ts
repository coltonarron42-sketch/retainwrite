import type { ClientExtractResult } from "@/lib/assignment/client-extract";

/** PDF metadata titles that should not become saved source keys. */
export function isJunkPdfDocumentTitle(title: string | null | undefined): boolean {
  const t = title?.replace(/\s+/g, " ").trim() ?? "";
  if (!t || t.length < 3) return true;
  if (/^untitled$/i.test(t)) return true;
  if (/^microsoft word\s*-/i.test(t)) return true;
  return false;
}

export function titleFromGenericSourceUpload(file: File, extracted: Extract<ClientExtractResult, { ok: true }>): string {
  const fromMeta = extracted.documentTitle?.replace(/\s+/g, " ").trim();
  if (fromMeta && !isJunkPdfDocumentTitle(fromMeta)) return fromMeta.slice(0, 300);
  const base = file.name.replace(/\.pdf$/i, "").replace(/\s+/g, " ").trim();
  const picked = base || file.name.replace(/\.pdf$/i, "").trim() || file.name;
  return picked.slice(0, 300);
}