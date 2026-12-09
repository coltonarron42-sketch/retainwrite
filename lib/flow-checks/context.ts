// SOP: coaching only, never generate submission text

import type { LocatedSentence } from "@/lib/flow-checks/types";

export function sentenceContextWindow(
  sentences: LocatedSentence[],
  flag: { sectionKey: string; sentenceIndex: number },
): { prev?: string; current: string; next?: string } {
  const inSection = sentences.filter((row) => row.sectionKey === flag.sectionKey);
  const index = inSection.findIndex((row) => row.sentenceIndex === flag.sentenceIndex);
  if (index < 0) return { current: "" };
  const current = inSection[index]!.text;
  const prev = index > 0 ? inSection[index - 1]!.text : undefined;
  const next = index < inSection.length - 1 ? inSection[index + 1]!.text : undefined;
  return { prev, current, next };
}