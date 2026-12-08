// SOP: coaching only, never generate submission text

import type { PauGradeSectionResult, PauGradeSnapshot } from "@/lib/pau-grade/types";
import { rollupSectionScores } from "@/lib/pau-grade/rollup";

export function mergeIncrementalPauGrade(input: {
  prior: PauGradeSnapshot;
  scoredSections: PauGradeSectionResult[];
  changedSectionKeys: string[];
  currentHashes: Record<string, string>;
  reasoning?: string;
  /** When true, saved overall reasoning is kept even if scoredSections carried new model text. */
  keepPriorReasoning?: boolean;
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
    reasoning: input.keepPriorReasoning
      ? input.prior.reasoning
      : input.reasoning?.trim() || input.prior.reasoning,
    basis: input.prior.basis,
    sections,
    sectionHashes: input.currentHashes,
  };
}

export function snapshotWithSectionHashes(snapshot: PauGradeSnapshot, hashes: Record<string, string>): PauGradeSnapshot {
  return { ...snapshot, sectionHashes: hashes };
}