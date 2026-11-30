/**
 * Stage 1 questions. New papers, demo, and a north-star flag that is still
 * unset get no interview. A question appears only when this paper already
 * has an answer, so older history can resume and nothing new is asked.
 */
export type Stage1PlanAnswer = { questionId: string; answerText: string; questionText?: string };

const LEGACY: { id: string; kind: string }[] = [
  { id: "interest_1", kind: "interest" },
  { id: "interest_2", kind: "interest" },
  { id: "bg_comfort", kind: "background" },
  { id: "coaching_take", kind: "coaching" },
  { id: "personal_1", kind: "personal" },
  { id: "fallback_voice", kind: "fallback_voice" },
];

export function buildStage1CoachingPlan(answers: Stage1PlanAnswer[]): { id: string; kind: string; text: string }[] {
  return LEGACY.flatMap((question) => {
    const saved = [...answers].reverse().find((answer) => answer.questionId === question.id && answer.answerText.trim());
    if (!saved) return [];
    return [{ id: question.id, kind: question.kind, text: saved.questionText?.trim() || question.id }];
  });
}

/** New papers and demo skip the early-take word gate. A legacy paper that already wrote one keeps it. */
export function stage1SkipsEarlyTake(input: {
  demoMode?: boolean;
  northstar?: boolean | null;
  hasEarlyTake?: boolean;
}): boolean {
  if (input.demoMode) return true;
  if (input.northstar !== false) return true;
  return !input.hasEarlyTake;
}
