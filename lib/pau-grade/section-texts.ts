// SOP: coaching only, never generate submission text

import { savedDraftProse as studentDraftText } from "@/lib/papers/student-paper";
import { sectionTextHashes } from "@/lib/papers/section-text-hash";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

export function sectionTextsFromDrafts(
  sections: { key: string; status?: string | null }[],
  drafts: Record<string, string | null | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const section of sections) {
    if ((section.status ?? "confirmed") !== "confirmed") continue;
    out[section.key] = studentDraftText(drafts, section.key);
  }
  return out;
}

export function snapshotWithSectionFingerprints(
  snapshot: PauGradeSnapshot,
  sections: { key: string; status?: string | null }[],
  drafts: Record<string, string | null | undefined>,
): PauGradeSnapshot {
  return {
    ...snapshot,
    sectionHashes: sectionTextHashes(sections, drafts),
    sectionTexts: sectionTextsFromDrafts(sections, drafts),
  };
}

/** No-edit reuse: add graded text map when missing; scores and notes stay unchanged. */
export function backfillSnapshotSectionTexts(
  snapshot: PauGradeSnapshot,
  sections: { key: string; status?: string | null }[],
  drafts: Record<string, string | null | undefined>,
): PauGradeSnapshot {
  if (snapshot.sectionTexts && Object.keys(snapshot.sectionTexts).length > 0) return snapshot;
  return {
    ...snapshot,
    sectionTexts: sectionTextsFromDrafts(sections, drafts),
  };
}

export function clientSafePauGradeSnapshot(snapshot: PauGradeSnapshot): PauGradeSnapshot {
  const { sectionTexts: _sectionTexts, ...safe } = snapshot;
  return safe;
}