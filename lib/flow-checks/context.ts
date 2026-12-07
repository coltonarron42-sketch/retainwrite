// SOP: coaching only, never generate submission text

import type { LocatedSentence } from "@/lib/flow-checks/types";

export function sentenceContextWindow(
  sentences: LocatedSentence[],
  flag: { sectionKey: string; sentenceIndex: number },
): { prev?: string; current: string; next?: string } {
  const index = sentences.findIndex(
    (row) => row.sectionKey === flag.sectionKey && row.sentenceIndex === flag.sentenceIndex,
  );
  if (index < 0) return { current: "" };
  const current = sentences[index]!.text;
  const prev = index > 0 ? sentences[index - 1]!.text : undefined;
  const next = index < sentences.length - 1 ? sentences[index + 1]!.text : undefined;
  return { prev, current, next };
}