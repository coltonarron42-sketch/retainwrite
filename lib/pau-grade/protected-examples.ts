// SOP: coaching only, never generate submission text

import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

/** On-topic Pau grade examples that must not be pasted into the student's draft. */
export function protectedPauGradeExamplesForSection(
  snapshot: PauGradeSnapshot | null | undefined,
  sectionKey: string,
): string[] {
  const hint = snapshot?.sections.find((row) => row.sectionKey === sectionKey)?.improvementHint;
  if (hint?.exampleProtected && hint.exampleSentence.trim()) return [hint.exampleSentence.trim()];
  return [];
}