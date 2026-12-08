// SOP: coaching only, never generate submission text

import { ghostDraftFromLocked, promptIntentIndex } from "@/lib/drafting/ghost-structure";
import type { DraftSectionRow } from "@/lib/drafting/write-order";

/** Ghost intent id(s) for the sentence about to be committed (zero ids is valid). */
export function sourceIdeaIdsForCoachingCommit(
  sections: DraftSectionRow[],
  sectionKey: string,
  proseBeforeCommit: string,
): string[] {
  const structure = ghostDraftFromLocked(sections);
  const section = structure.sections.find((row) => row.sectionKey === sectionKey);
  if (!section?.intents.length) return [];
  const index = promptIntentIndex(structure, sectionKey, proseBeforeCommit);
  const intent = section.intents[index];
  return intent?.id ? [intent.id] : [];
}