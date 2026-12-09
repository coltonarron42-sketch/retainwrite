import type { ClientExtractResult } from "@/lib/assignment/client-extract";

/** PDF metadata titles that should not become saved source keys. */
export function isJunkPdfDocumentTitle(title: string | null | undefined): boolean {
  const t = title?.replace(/\s+/g, " ").trim() ?? "";
  if (!t || t.length < 3) return true;
  if (/^untitled$/i.test(t)) return true;
  if (/^microsoft word\s*-/i.test(t)) return true;
  return false;
}

/** Filename stem for generic uploads: strip extension, underscores → spaces, preserve casing. */
export function genericUploadFilenameStem(fileName: string): string {
  const stem = fileName.replace(/\.[^.]+$/i, "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
  return stem || fileName.replace(/\s+/g, " ").trim();
}

export function titleFromGenericSourceUpload(file: File, extracted: Extract<ClientExtractResult, { ok: true }>): string {
  const fromMeta = extracted.documentTitle?.replace(/\s+/g, " ").trim();
  if (fromMeta && !isJunkPdfDocumentTitle(fromMeta)) return fromMeta.slice(0, 300);
  return genericUploadFilenameStem(file.name).slice(0, 300);
}