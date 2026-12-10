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

/** Insert a new sentence at `insertAt` (0 = before first). */
export function insertSectionSentence(sectionText: string, insertAt: number, newSentence: string): string {
  const trimmed = newSentence.replace(/\s+/g, " ").trim();
  if (!trimmed) return sectionText;
  const parts = splitSentences(sectionText);
  const at = Math.max(0, Math.min(insertAt, parts.length));
  const next = [...parts.slice(0, at), trimmed, ...parts.slice(at)];
  return next.join(" ");
}

export function sectionSentenceList(sectionText: string): string[] {
  const parts = splitSentences(sectionText);
  if (parts.length) return parts;
  const prose = sectionText.replace(/\s+/g, " ").trim();
  return prose ? [prose] : [];
}