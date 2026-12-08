// SOP: coaching only, never generate submission text

import type { LocatedSentence } from "@/lib/flow-checks/types";
import { PAU_GRADER_VERSION } from "@/lib/pau-grade/grader-version";
import { improvementHintForSection } from "@/lib/pau-grade/improvement-hint";
import { pauGradeOverallReasoning } from "@/lib/pau-grade/overall-reasoning";
import { rollupSectionScores } from "@/lib/pau-grade/rollup";
import type { PauGradeSectionResult, PauGradeSnapshot } from "@/lib/pau-grade/types";

export function finalizePauGradeSnapshot(input: {
  snapshot: PauGradeSnapshot;
  sectionMeta: { key: string; kind: string }[];
  drafts: Record<string, string | null | undefined>;
  thesis: string;
  sentences: LocatedSentence[];
}): PauGradeSnapshot {
  const usedExamples = new Set<string>();
  const sections: PauGradeSectionResult[] = input.snapshot.sections.map((row, index) => {
    if (!row.improvementHint) return row;
    const kind = input.sectionMeta.find((meta) => meta.key === row.sectionKey)?.kind ?? "body";
    const modelExample =
      row.improvementHint.exampleSentence ||
      (row.improvementHint as { hint?: string; text?: string }).hint ||
      (row.improvementHint as { text?: string }).text ||
      null;
    const improvementHint = improvementHintForSection({
      kind,
      thesis: input.thesis,
      sentences: input.sentences,
      modelExample,
      sectionIndex: index,
      usedExamples,
    });
    return { ...row, improvementHint };
  });

  return {
    ...input.snapshot,
    graderVersion: PAU_GRADER_VERSION,
    sections,
    totalPercent: rollupSectionScores(sections.map((section) => section.scorePercent)),
    reasoning: pauGradeOverallReasoning({
      modelReasoning: input.snapshot.reasoning,
      sections,
      drafts: input.drafts,
    }),
  };
}