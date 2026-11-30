/**
 * Stage 1 questions. New papers, demo, and a north-star flag that is still
 * unset get no interview. A question appears only when this paper already
 * has an answer, so older history can resume and nothing new is asked.
 */
export type Stage1PlanAnswer = { questionId: string; answerText: string; questionText?: string };

export function buildStage1CoachingPlan(_answers: Stage1PlanAnswer[]): { id: string; kind: string; text: string }[] {
  return [];
}

/** No Stage 1 word gate. Assignment, summary, and Begin coaching are the whole step. */
export function stage1SkipsEarlyTake(_input: {
  demoMode?: boolean;
  northstar?: boolean | null;
  hasEarlyTake?: boolean;
}): boolean {
  return true;
}
