// SOP: coaching only, never generate submission text

import type { DraftSectionRow } from "@/lib/drafting/write-order";
import { lockedIntentTexts } from "@/lib/drafting/section-intents";

/**
 * Saving draft sentences must not remove locked ideas from section metadata.
 * Unused ideas stay visible on partial sections (full locked list preserved).
 */
export function lockedNotesPreservedAcrossSave(before: DraftSectionRow[], after: DraftSectionRow[]): boolean {
  const byKey = (rows: DraftSectionRow[]) => new Map(rows.map((row) => [row.key, row]));
  const afterMap = byKey(after);
  for (const row of before) {
    const next = afterMap.get(row.key);
    if (!next) continue;
    const priorLocked = lockedIntentTexts(row);
    const nextLocked = lockedIntentTexts(next);
    if (priorLocked.length > nextLocked.length) return false;
    for (const note of priorLocked) {
      if (!nextLocked.includes(note)) return false;
    }
  }
  return true;
}