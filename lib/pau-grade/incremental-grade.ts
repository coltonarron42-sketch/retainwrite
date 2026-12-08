// SOP: coaching only, never generate submission text

import { sectionTextsFromDrafts } from "@/lib/pau-grade/section-texts";
import { pauGradeOverallReasoning } from "@/lib/pau-grade/overall-reasoning";
import { rollupSectionScores } from "@/lib/pau-grade/rollup";
import type { PauGradeSectionResult, PauGradeSnapshot } from "@/lib/pau-grade/types";

export function mergeIncrementalPauGrade(input: {
  prior: PauGradeSnapshot;
  scoredSections: PauGradeSectionResult[];
  changedSectionKeys: string[];
  currentHashes: Record<string, string>;
  sectionMeta: { key: string; status?: string | null }[];
  drafts: Record<string, string | null | undefined>;
  modelReasoning?: string;
}): PauGradeSnapshot {
  const changed = new Set(input.changedSectionKeys);
  const byKey = new Map(input.scoredSections.map((row) => [row.sectionKey, row]));
  const sections = input.prior.sections.map((row) => (changed.has(row.sectionKey) ? byKey.get(row.sectionKey) ?? row : row));
  for (const row of input.scoredSections) {
    if (!sections.some((existing) => existing.sectionKey === row.sectionKey)) sections.push(row);
  }
  return {
    v: 1,
    at: Date.now(),
    totalPercent: rollupSectionScores(sections.map((row) => row.scorePercent)),
    reasoning: pauGradeOverallReasoning({
      modelReasoning: input.modelReasoning ?? input.prior.reasoning,
      sections,
      drafts: input.drafts,
    }),
    basis: input.prior.basis,
    sections,
    sectionHashes: input.currentHashes,
    sectionTexts: sectionTextsFromDrafts(input.sectionMeta, input.drafts),
  };
}

export function snapshotWithSectionHashes(snapshot: PauGradeSnapshot, hashes: Record<string, string>): PauGradeSnapshot {
  return { ...snapshot, sectionHashes: hashes };
}