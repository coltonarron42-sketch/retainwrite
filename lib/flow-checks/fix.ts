// SOP: coaching only, never generate submission text

import { splitSentences } from "@/lib/text/sentences";

/** Replace one sentence in a section draft. Student words only. */
export function replaceSectionSentence(sectionText: string, sentenceIndex: number, newSentence: string): string {
  const trimmed = newSentence.replace(/\s+/g, " ").trim();
  const parts = splitSentences(sectionText);
  if (!parts.length) return trimmed;
  if (sentenceIndex < 0 || sentenceIndex >= parts.length) return sectionText;
  parts[sentenceIndex] = trimmed;
  return parts.join(" ");
}