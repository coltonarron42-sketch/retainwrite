// SOP: coaching only, never generate submission text

import { confirmedNotes } from "@/lib/coaching/locked-notes";
import { sectionKindOf } from "@/lib/drafting/section-kind";
import type { DraftSectionRow } from "@/lib/drafting/write-order";

const CONCLUSION_FALLBACK = ["Look back at what you showed.", "Land why it matters."];

/** All locked points for ghost intents, not just the last confirmed note. */
export function lockedIntentTexts(row: DraftSectionRow): string[] {
  const locked = (row.lockedNotes ?? []).map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (locked.length) return locked;
  return confirmedNotes(row.ideas);
}

/** Sentence intents Pau counts for completion gates (conclusion floor: 2). */
export function intentTextsForGhost(row: DraftSectionRow): string[] {
  const notes = lockedIntentTexts(row);
  if (sectionKindOf(row.kind) === "conclusion") {
    const target = Math.max(2, notes.length);
    const pool = notes.length ? notes : CONCLUSION_FALLBACK;
    const intents: string[] = [];
    for (let index = 0; index < target; index += 1) {
      intents.push(pool[index] ?? pool[pool.length - 1] ?? CONCLUSION_FALLBACK[index % 2]!);
    }
    return intents;
  }
  if (notes.length) return notes;
  return [""];
}

export function requiredSentenceCountForSection(row: DraftSectionRow): number {
  return intentTextsForGhost(row).length;
}