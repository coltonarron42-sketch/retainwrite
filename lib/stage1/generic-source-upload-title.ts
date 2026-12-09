import type { ClientExtractResult } from "@/lib/assignment/client-extract";

export function titleFromGenericSourceUpload(file: File, extracted: Extract<ClientExtractResult, { ok: true }>): string {
  const fromMeta = extracted.documentTitle?.replace(/\s+/g, " ").trim();
  if (fromMeta && fromMeta.length >= 3) return fromMeta.slice(0, 300);
  const base = file.name.replace(/\.pdf$/i, "").replace(/\s+/g, " ").trim();
  return (base || file.name).slice(0, 300);
}