// SOP: coaching only, never generate submission text
// Client-safe text classifiers (no Node or server-only imports).

import { isLowQualitySourceText } from "@/lib/flow-checks/source-text-quality";
import type { IntakeSourceCheckStatus } from "@/lib/intake/source-check-types";

const SECTION_MARKER_RE = /\b(introduction|methods|results|discussion|references)\b/gi;

function scholarlySectionMarkerCount(body: string): number {
  const found = new Set<string>();
  for (const m of body.matchAll(SECTION_MARKER_RE)) {
    if (m[0]) found.add(m[0].toLowerCase());
  }
  return found.size;
}

/** Full article text — above abstract length; used for OA hits and overlap ranking. */
export function isReadableFullSourceText(text: string | null | undefined): boolean {
  const body = text?.replace(/\s+/g, " ").trim() ?? "";
  if (!body || body.length < 80 || isLowQualitySourceText(body)) return false;
  if (body.length >= 6_000) return true;
  return body.length >= 3_000 && scholarlySectionMarkerCount(body) >= 2;
}

export function classifyIntakeSourceText(text: string | null | undefined): IntakeSourceCheckStatus {
  const body = text?.replace(/\s+/g, " ").trim() ?? "";
  if (!body || body.length < 80) return "unreadable";
  if (isReadableFullSourceText(body)) return "readable_full";
  if (isLowQualitySourceText(body) && body.length < 200) return "unreadable";
  if (body.length >= 80) return "abstract_only";
  return "unreadable";
}

/** Student-uploaded PDF: any non-empty extraction counts as full text for coaching. */
export function classifyIntakeUploadedSourceText(text: string | null | undefined): IntakeSourceCheckStatus {
  const body = text?.replace(/\s+/g, " ").trim() ?? "";
  if (!body) return "unreadable";
  return "readable_full";
}

export const INTAKE_UPLOAD_SHORT_TEXT_CHARS = 200;