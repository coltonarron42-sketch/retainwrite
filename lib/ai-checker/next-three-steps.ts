import {
  AI_CHECKER_NEXT_THREE_STEP_2,
  AI_CHECKER_NEXT_THREE_STEP_3,
  AI_CHECKER_NEXT_THREE_STEP_1_FALLBACK_FOCUS,
} from "@/lib/ai-checker/copy";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

function lowestGradeFocusName(snapshot: PauGradeSnapshot): string | null {
  const candidates: { name: string; score: number }[] = [];
  for (const row of snapshot.criteria ?? []) {
    candidates.push({ name: row.name, score: row.scorePercent });
  }
  for (const row of snapshot.sections) {
    candidates.push({ name: row.title, score: row.scorePercent });
  }
  if (!candidates.length) return null;
  const minScore = Math.min(...candidates.map((row) => row.score));
  const tied = candidates.filter((row) => row.score === minScore);
  tied.sort((a, b) => a.name.localeCompare(b.name));
  return tied[0]?.name ?? null;
}

export function buildAiCheckerNextThreeSteps(snapshot: PauGradeSnapshot): readonly [string, string, string] {
  const focus = lowestGradeFocusName(snapshot) ?? AI_CHECKER_NEXT_THREE_STEP_1_FALLBACK_FOCUS;
  return [
    `Open ${focus} and answer its question in your own words.`,
    AI_CHECKER_NEXT_THREE_STEP_2,
    AI_CHECKER_NEXT_THREE_STEP_3,
  ];
}