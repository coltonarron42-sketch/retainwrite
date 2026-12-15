import type { AssignmentRequirements } from "@/lib/assignment/schema";
import {
  buildCriterionAssessment,
  criterionNamesAffectedBySections,
  type BuildCriterionInput,
} from "@/lib/pau-grade/criterion-assessment";
import { letterGradeForPercent, letterScaleSourceTexts, parseLetterGradeScale } from "@/lib/pau-grade/letter-scale";
import { dedupeCriteriaToRubricOrder } from "@/lib/pau-grade/dedupe-rubric-criteria";
import { openSectionTitles } from "@/lib/pau-grade/open-sections";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

export type EnrichPauGradeInput = {
  snapshot: PauGradeSnapshot;
  requirements: AssignmentRequirements | null;
  sections: { key: string; title: string; kind?: string; status?: string | null }[];
  drafts: Record<string, string | null | undefined>;
  sectionSentences?: Record<string, string[]>;
  /** Partial regrade: only these section keys changed. */
  changedSectionKeys?: string[];
};

export function enrichPauGradeSnapshot(input: EnrichPauGradeInput): PauGradeSnapshot {
  const openTitles = openSectionTitles(input.sections, input.drafts);
  const criterionNamesToRescore =
    input.changedSectionKeys?.length && input.snapshot.criteria?.length
      ? criterionNamesAffectedBySections(input.snapshot.criteria, input.changedSectionKeys)
      : undefined;

  const buildInput: BuildCriterionInput = {
    requirements: input.requirements,
    sections: input.sections,
    sectionResults: input.snapshot.sections,
    openSectionTitles: openTitles,
    criterionNamesToRescore,
    priorCriteria: input.snapshot.criteria,
    drafts: input.drafts,
    sectionSentences: input.sectionSentences,
  };

  const { criteria, totalPercent, basisScoringNote } = buildCriterionAssessment(buildInput);
  const dedupedCriteria = dedupeCriteriaToRubricOrder(criteria, input.requirements);
  const scale = parseLetterGradeScale(letterScaleSourceTexts(input.requirements));
  const letterGrade = letterGradeForPercent(totalPercent, scale);

  return {
    ...input.snapshot,
    totalPercent,
    criteria: dedupedCriteria,
    letterGrade: letterGrade ?? undefined,
    basisScoringNote: basisScoringNote ?? undefined,
    openSectionTitles: openTitles.length ? openTitles : undefined,
  };
}