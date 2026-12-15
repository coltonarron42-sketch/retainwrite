// SOP: coaching only, never generate submission text

import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { criterionNamesAffectedBySections } from "@/lib/pau-grade/criterion-assessment";
import { enrichPauGradeSnapshot } from "@/lib/pau-grade/enrich-snapshot";
import { sectionTextsFromDrafts } from "@/lib/pau-grade/section-texts";
import { pauGradeOverallReasoning } from "@/lib/pau-grade/overall-reasoning";
import { rollupSectionScores } from "@/lib/pau-grade/rollup";
import type { PauGradeSectionResult, PauGradeSnapshot } from "@/lib/pau-grade/types";

export function mergeIncrementalPauGrade(input: {
  prior: PauGradeSnapshot;
  scoredSections: PauGradeSectionResult[];
  changedSectionKeys: string[];
  currentHashes: Record<string, string>;
  sectionMeta: { key: string; title: string; kind?: string; status?: string | null }[];
  drafts: Record<string, string | null | undefined>;
  sectionSentences?: Record<string, string[]>;
  modelReasoning?: string;
  requirements?: AssignmentRequirements | null;
}): PauGradeSnapshot {
  const changed = new Set(input.changedSectionKeys);
  const byKey = new Map(input.scoredSections.map((row) => [row.sectionKey, row]));
  const sections = input.prior.sections.map((row) => (changed.has(row.sectionKey) ? byKey.get(row.sectionKey) ?? row : row));
  for (const row of input.scoredSections) {
    if (!sections.some((existing) => existing.sectionKey === row.sectionKey)) sections.push(row);
  }
  const base: PauGradeSnapshot = {
    v: 1,
    at: Date.now(),
    totalPercent: input.prior.totalPercent,
    reasoning: pauGradeOverallReasoning({
      modelReasoning: input.modelReasoning ?? input.prior.reasoning,
      sections,
      drafts: input.drafts,
    }),
    basis: input.prior.basis,
    sections,
    sectionHashes: input.currentHashes,
    sectionTexts: sectionTextsFromDrafts(input.sectionMeta, input.drafts),
    criteria: input.prior.criteria,
    letterGrade: input.prior.letterGrade,
    basisScoringNote: input.prior.basisScoringNote,
    openSectionTitles: input.prior.openSectionTitles,
    gradeSource: input.prior.gradeSource,
    fallbackReason: input.prior.fallbackReason,
    citationAudit: input.prior.citationAudit,
  };
  if (!input.requirements) {
    return {
      ...base,
      totalPercent: rollupSectionScores(sections.map((row) => row.scorePercent)),
    };
  }
  const affected = criterionNamesAffectedBySections(input.prior.criteria, input.changedSectionKeys);
  return enrichPauGradeSnapshot({
    snapshot: base,
    requirements: input.requirements,
    sections: input.sectionMeta,
    drafts: input.drafts,
    sectionSentences: input.sectionSentences,
    changedSectionKeys: affected.length ? input.changedSectionKeys : undefined,
  });
}

export function snapshotWithSectionHashes(snapshot: PauGradeSnapshot, hashes: Record<string, string>): PauGradeSnapshot {
  return { ...snapshot, sectionHashes: hashes };
}