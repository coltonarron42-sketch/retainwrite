// SOP: coaching only, never generate submission text

import type { LocatedSentence } from "@/lib/flow-checks/types";
import { improvementHintForSection } from "@/lib/pau-grade/improvement-hint";
import { rollupSectionScores } from "@/lib/pau-grade/rollup";
import type { PauGradeSectionResult, PauGradeSnapshot } from "@/lib/pau-grade/types";

function modelExampleFromHint(hint: PauGradeSectionResult["improvementHint"]): string | null {
  if (!hint) return null;
  return (
    hint.exampleSentence?.trim() ||
    (hint as { hint?: string }).hint?.trim() ||
    (hint as { text?: string }).text?.trim() ||
    null
  );
}

/** Dedupe coaching examples among newly scored sections; unchanged sections stay as stored. */
export function dedupeImprovementHintsForSections(input: {
  snapshot: PauGradeSnapshot;
  sectionKeysToRefresh: string[];
  sectionMeta: { key: string; kind: string }[];
  thesis: string;
  sentences: LocatedSentence[];
}): PauGradeSnapshot {
  const refresh = new Set(input.sectionKeysToRefresh);
  if (!refresh.size) return input.snapshot;

  const usedExamples = new Set<string>();
  for (const row of input.snapshot.sections) {
    if (refresh.has(row.sectionKey)) continue;
    const example = modelExampleFromHint(row.improvementHint);
    if (example) usedExamples.add(example);
  }

  const sections: PauGradeSectionResult[] = input.snapshot.sections.map((row, index) => {
    if (!refresh.has(row.sectionKey) || !row.improvementHint) return row;
    const kind = input.sectionMeta.find((meta) => meta.key === row.sectionKey)?.kind ?? "body";
    const modelExample = modelExampleFromHint(row.improvementHint);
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
    sections,
    totalPercent: rollupSectionScores(sections.map((section) => section.scorePercent)),
  };
}