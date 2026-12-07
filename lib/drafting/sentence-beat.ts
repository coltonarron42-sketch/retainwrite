// SOP: coaching only, never generate submission text

import { splitSentences } from "@/lib/text/sentences";

/**
 * Which sentence slot is active in a section. Extra ideas expand in-order inside the section;
 * never jump to a later intent before earlier ones have text.
 */
export function activeSentenceIndex(
  committed: string[],
  intents: string[],
): { index: number; writingFirst: boolean } {
  const written = committed.length;
  const capped = Math.min(written, Math.max(0, intents.length - 1));
  return { index: capped, writingFirst: written === 0 };
}

export function nextIntentText(intents: string[], index: number): string | null {
  return intents[index]?.trim() || null;
}

/** Merge wip into committed for display order without skipping empty intents. */
export function sectionSentences(committed: string[], wip: string): string[] {
  const parts = splitSentences(wip);
  return [...committed, ...parts];
}