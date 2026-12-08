// SOP: coaching only, never generate submission text

import type { PauGradeSectionResult, PauGradeSnapshot } from "@/lib/pau-grade/types";

export const INCREMENTAL_REGRADE_NEUTRAL_NOTE = "This section was regraded after your edit.";

export function normalizeGradeNote(note: string): string {
  return note.replace(/\s+/g, " ").trim().toLowerCase();
}

export function gradeNotesMatch(a: string, b: string): boolean {
  const left = normalizeGradeNote(a);
  const right = normalizeGradeNote(b);
  return Boolean(left) && left === right;
}

/** Changed sections whose model note repeats the prior snapshot note verbatim. */
export function staleIncrementalNoteSectionKeys(input: {
  scoredSections: PauGradeSectionResult[];
  priorSnapshot: PauGradeSnapshot;
  changedSectionKeys: string[];
}): string[] {
  const changed = new Set(input.changedSectionKeys);
  const priorByKey = new Map(input.priorSnapshot.sections.map((row) => [row.sectionKey, row]));
  return input.scoredSections
    .filter((row) => changed.has(row.sectionKey))
    .filter((row) => {
      const prior = priorByKey.get(row.sectionKey);
      return prior ? gradeNotesMatch(row.note, prior.note) : false;
    })
    .map((row) => row.sectionKey);
}

export function applyNeutralNotesForStaleSections(input: {
  scoredSections: PauGradeSectionResult[];
  priorSnapshot: PauGradeSnapshot;
  sectionKeys: string[];
}): PauGradeSectionResult[] {
  if (!input.sectionKeys.length) return input.scoredSections;
  const stale = new Set(input.sectionKeys);
  const priorByKey = new Map(input.priorSnapshot.sections.map((row) => [row.sectionKey, row]));
  return input.scoredSections.map((row) => {
    if (!stale.has(row.sectionKey)) return row;
    const prior = priorByKey.get(row.sectionKey);
    if (!prior || !gradeNotesMatch(row.note, prior.note)) return row;
    return { ...row, note: INCREMENTAL_REGRADE_NEUTRAL_NOTE };
  });
}

const MEETS_BAR = 85;

/** Apply retry notes only; first-pass score and hints stay for grade stability. */
export function mergeRetriedSectionRows(
  base: PauGradeSectionResult[],
  retry: PauGradeSectionResult[],
): PauGradeSectionResult[] {
  const byKey = new Map(retry.map((row) => [row.sectionKey, row]));
  return base.map((row) => {
    const retried = byKey.get(row.sectionKey);
    if (!retried) return row;
    const note = retried.note?.trim() || row.note;
    return {
      ...row,
      note,
      meetsBar: row.scorePercent >= MEETS_BAR,
    };
  });
}