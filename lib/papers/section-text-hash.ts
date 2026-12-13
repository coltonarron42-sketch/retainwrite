// SOP: coaching only, never generate submission text

import { createHash } from "node:crypto";
import { savedDraftProse as studentDraftText } from "@/lib/papers/student-paper";

/** Stable fingerprint of the student's saved section text (autosave row only). */
export function hashSectionSavedText(text: string): string {
  return createHash("sha256").update(text.normalize("NFKC")).digest("hex").slice(0, 16);
}

export function sectionTextHashes(
  sections: { key: string; status?: string | null }[],
  drafts: Record<string, string | null | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const section of sections) {
    if ((section.status ?? "confirmed") !== "confirmed") continue;
    out[section.key] = hashSectionSavedText(studentDraftText(drafts, section.key));
  }
  return out;
}

/** Section keys whose saved text differs between two fingerprint maps (includes new sections). */
export function changedSectionKeys(
  prior: Record<string, string> | undefined,
  current: Record<string, string>,
): string[] {
  const keys = new Set([...Object.keys(prior ?? {}), ...Object.keys(current)]);
  const changed: string[] = [];
  for (const key of keys) {
    if ((prior ?? {})[key] !== current[key]) changed.push(key);
  }
  return changed.sort();
}