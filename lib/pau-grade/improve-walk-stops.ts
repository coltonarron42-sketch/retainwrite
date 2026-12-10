import { improvementHintForSection } from "@/lib/pau-grade/improvement-hint";
import type { PauGradeCriterionResult, PauGradeSnapshot } from "@/lib/pau-grade/types";
import type { LocatedSentence } from "@/lib/flow-checks/types";

export type PauGradeImproveStop = {
  stopId: string;
  criterionName: string;
  sectionKey: string;
  sectionTitle: string;
  gapSummary: string;
  whyItMatters: string;
  structureNote: string;
  leadIn: string | null;
  exampleSentence: string;
  exampleProtected: boolean;
};

export function weightedCriterionGap(row: PauGradeCriterionResult): number {
  return Math.max(0, row.weight) * Math.max(0, 100 - row.scorePercent);
}

/** Biggest opportunity first, then largest weighted gap (criterion order stable within ties). */
export function orderCriteriaForImproveWalk(criteria: PauGradeCriterionResult[]): PauGradeCriterionResult[] {
  if (!criteria.length) return [];
  const biggest = criteria.find((row) => row.highlight === "biggest_opportunity");
  const rest = criteria
    .filter((row) => row.name !== biggest?.name)
    .sort((a, b) => weightedCriterionGap(b) - weightedCriterionGap(a) || a.name.localeCompare(b.name));
  return biggest ? [biggest, ...rest] : rest;
}

export function primarySectionKeyForCriterion(row: PauGradeCriterionResult): string {
  return row.sectionKeys[0] ?? "intro";
}

export function buildImproveWalkStops(input: {
  snapshot: PauGradeSnapshot;
  sections: { key: string; title: string; kind: string }[];
  thesis: string;
  sentences: LocatedSentence[];
}): PauGradeImproveStop[] {
  const criteria = orderCriteriaForImproveWalk(input.snapshot.criteria ?? []);
  if (!criteria.length) return [];
  const byKey = new Map(input.sections.map((row) => [row.key, row]));
  const usedExamples = new Set<string>();
  return criteria.map((criterion, index) => {
    const sectionKey = primarySectionKeyForCriterion(criterion);
    const meta = byKey.get(sectionKey);
    const hint = improvementHintForSection({
      kind: meta?.kind ?? "body",
      thesis: input.thesis,
      sentences: input.sentences,
      sectionIndex: index,
      usedExamples,
    });
    return {
      stopId: `${criterion.name}::${sectionKey}`,
      criterionName: criterion.name,
      sectionKey,
      sectionTitle: meta?.title ?? sectionKey,
      gapSummary: criterion.missing.trim() || criterion.why,
      whyItMatters: criterion.why,
      structureNote: hint.structureNote,
      leadIn: hint.leadIn,
      exampleSentence: hint.exampleSentence,
      exampleProtected: hint.exampleProtected,
    };
  });
}

export function improveWalkExampleSentences(stops: PauGradeImproveStop[]): string[] {
  const out = new Set<string>();
  for (const stop of stops) {
    if (stop.exampleSentence.trim()) out.add(stop.exampleSentence.trim());
  }
  return [...out];
}