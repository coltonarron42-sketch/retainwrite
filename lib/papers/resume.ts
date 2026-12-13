export type ResumePointer = {
  stage: number;
  sectionKey?: string | null;
  questionId?: string | null;
  screen?: string | null;
  /** Client clock (ms) when this position was reached. */
  at?: number;
};

export function continueHref(paper: {
  id: string;
  current_stage: number;
  resume?: ResumePointer | null;
}): string {
  const resumeStage = paper.resume?.stage;
  const current = paper.current_stage;
  // Outline is not a student stage. A paper past research opens its skeleton.
  if (current >= 3) return `/app/papers/${paper.id}`;
  // Continue opens the paper's own stage, never one ahead.
  const safeStage = current;
  const params = new URLSearchParams();
  if (resumeStage === safeStage) {
    if (paper.resume?.sectionKey) params.set("section", paper.resume.sectionKey);
    if (paper.resume?.questionId) params.set("question", paper.resume.questionId);
    if (paper.resume?.screen) params.set("screen", paper.resume.screen);
  }
  const query = params.toString();
  return `/app/papers/${paper.id}/chat${query ? `?${query}` : ""}`;
}

export const DRAFT_SAVE_DELAY_MS = 2000;

/**
 * Neutral data-integrity rule: a resume pointer may only describe the paper's
 * own stage or a later one; a lower-stage pointer is ignored for papers.resume.
 */
export function resumeWriteAllowed(resumeStage: number, paperStage: number): boolean {
  return Number.isInteger(resumeStage) && Number.isInteger(paperStage) && resumeStage >= paperStage;
}

/**
 * Stages 3–6 are not student pages. They return to My Papers and do not
 * change the paper. Resume stays exactly as it was stored.
 */
export function laterStageExit(stage: number): { href: "/app" } | null {
  if (!Number.isInteger(stage) || stage < 3) return null;
  return { href: "/app" };
}

/** A /stage/3 or later visit does not write resume. */
export function resumeAfterLaterStageVisit<T>(resume: T): T {
  return resume;
}
