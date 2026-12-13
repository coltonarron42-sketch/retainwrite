import { resolvePaperWelcomeStage, type PaperWelcomeStage } from "@/lib/coach/welcome-back";

export type LaterStep = Exclude<PaperWelcomeStage, "ready" | "research">;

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
 * Rank resume screens so stage-2 loop pointers (0) stay below post-lock steps (1-5).
 */
export function resumeScreenRank(screen: string | null | undefined): number {
  const clean = (screen ?? "").trim();
  if (clean === "pau_grade") return 5;
  if (clean === "export") return 4;
  if (clean === "formatting") return 3;
  if (clean === "flow_checks") return 2;
  if (clean === "drafting" || clean === "draft" || clean === "milestone" || clean === "payoff") {
    return 1;
  }
  return 0;
}

/**
 * Resolve the paper's real post-lock step (or null for stage 1 / active stage 2).
 * Reuses resolvePaperWelcomeStage so chat copy and rendered surface always agree.
 */
export function laterStepFor(input: {
  currentStage?: number | null;
  resumeScreen?: string | null;
  flowProgressRaw?: string | null;
  hasDrafts?: boolean;
  emptySection?: boolean;
  allSectionsDone?: boolean;
}): LaterStep | null {
  const stage = typeof input.currentStage === "number" ? input.currentStage : 1;
  const hasFlow = Boolean(input.flowProgressRaw?.trim());
  const hasDrafts = Boolean(input.hasDrafts) || Boolean(input.emptySection);
  const postLock = resumeScreenRank(input.resumeScreen) > 0;
  const readyDone = (input.resumeScreen ?? "").trim() === "ready" && Boolean(input.allSectionsDone);
  if (stage < 3 && !postLock && !hasFlow && !hasDrafts && !readyDone) return null;

  const resolved = resolvePaperWelcomeStage({
    resumeScreen: input.resumeScreen,
    flowProgressRaw: input.flowProgressRaw,
    hasDraft: hasDrafts,
    emptySection: input.emptySection,
    allSectionsDone: input.allSectionsDone,
  });
  if (resolved !== "ready" && resolved !== "research") return resolved;
  return hasFlow ? "flow_checks" : "drafting";
}

/**
 * Neutral data-integrity rule: a resume pointer may only describe the paper's
 * own stage or a later one, and a stage-2 loop pointer (rank 0) never overwrites
 * a stored post-lock screen.
 */
export function resumeWriteAllowed(
  resumeStage: number,
  paperStage: number,
  storedScreen?: string | null,
  nextScreen?: string | null,
): boolean {
  if (!Number.isInteger(resumeStage) || !Number.isInteger(paperStage) || resumeStage < paperStage) {
    return false;
  }
  if (resumeScreenRank(storedScreen) > 0 && resumeScreenRank(nextScreen) === 0) {
    return false;
  }
  return true;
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
