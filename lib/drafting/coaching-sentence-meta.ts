// SOP: coaching only, never generate submission text

import { lockedIntentTexts } from "@/lib/drafting/section-intents";
import type { DraftSectionRow } from "@/lib/drafting/write-order";
import { splitSentences } from "@/lib/text/sentences";

function priorSentenceCount(proseBeforeCommit: string): number {
  const lines = proseBeforeCommit
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  let count = 0;
  for (const line of lines) {
    count += splitSentences(line).length;
  }
  return count;
}

/** Real locked idea id for the sentence about to be committed, or empty when none applies. */
export function sourceIdeaIdsForCoachingCommit(
  sections: DraftSectionRow[],
  sectionKey: string,
  proseBeforeCommit: string,
): string[] {
  let target: DraftSectionRow | null = null;
  for (const row of sections) {
    if (row.key === sectionKey) {
      target = row;
      break;
    }
  }
  if (!target || (target.status ?? "confirmed") !== "confirmed") return [];
  const lockedIdeas = lockedIntentTexts(target);
  if (!lockedIdeas.length) return [];
  const slot = priorSentenceCount(proseBeforeCommit);
  if (slot < 0 || slot >= lockedIdeas.length) return [];
  return [`${target.key}:${slot}`];
}