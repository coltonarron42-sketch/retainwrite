// SOP: coaching only, never generate submission text

import type { FlowAnalysis } from "@/lib/flow-checks/types";
import type { PauGradeHistory } from "@/lib/pau-grade/types";
import { coachingExampleStringsFromSection, coachingExampleStringsFromValue } from "@/lib/papers/coaching-example-harvest";

function pushExample(set: Set<string>, raw: string | null | undefined): void {
  const trimmed = raw?.trim();
  if (trimmed) set.add(trimmed);
}

export function pauGradeExamplesFromHistory(history: PauGradeHistory | null | undefined): string[] {
  const out = new Set<string>();
  for (const snapshot of history?.snapshots ?? []) {
    for (const section of snapshot.sections) {
      for (const example of coachingExampleStringsFromSection(section)) out.add(example);
      pushExample(out, section.improvementHint?.exampleSentence);
    }
  }
  return [...out];
}

export function flowCheckExamplesFromAnalysis(analysis: FlowAnalysis | null | undefined): string[] {
  const out = new Set<string>();
  for (const flag of analysis?.flags ?? []) {
    pushExample(out, flag.conceptExample);
    pushExample(out, flag.transitionHint);
  }
  return [...out];
}

export function coachingPasteBlocklist(parts: string[][]): string[] {
  const out = new Set<string>();
  for (const list of parts) {
    for (const row of list) out.add(row);
  }
  return [...out];
}