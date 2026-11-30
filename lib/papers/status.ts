import type { ResumePointer } from "@/lib/papers/resume";

/**
 * A plain status for My Papers. Derived from the stage and the resume pointer.
 * No new column. "Ready" is only set when the student finishes the last section.
 */
export function paperListStatus(
  paper: { current_stage: number; resume?: Pick<ResumePointer, "screen"> | null },
  opts?: { hasDraft?: boolean },
): string {
  const screen = paper.resume?.screen ?? "";
  if (screen === "ready") return "Ready";
  if (
    opts?.hasDraft ||
    screen === "drafting" ||
    screen === "draft" ||
    screen === "milestone" ||
    screen === "payoff"
  ) {
    return "Drafting";
  }
  if (paper.current_stage <= 1) return "Assignment";
  if (paper.current_stage === 2) return "Research";
  if (paper.current_stage === 3) return "Outline";
  if (paper.current_stage === 4) return "Sources";
  if (paper.current_stage === 5) return "Drafting";
  return "Revise";
}

export function fundingLabel(paper: { is_free_paper?: boolean; funded_by?: string | null }): string {
  if (paper.is_free_paper) return "Free";
  if (paper.funded_by === "pack3") return "Pack credit";
  if (paper.funded_by === "single") return "Single";
  return "Unfunded";
}

/** Where My Papers sends a click. The paper opens its skeleton, not the Stage 2 chat. */
export function paperHomeHref(paperId: string): string {
  return `/app/papers/${paperId}`;
}

/**
 * Continue coaching opens the first section that still needs attention.
 * Stage 1 stays on the assignment. A paper with nothing left open stays on its stage.
 */
export function continueCoachingHref(
  paperId: string,
  stage: number,
  rows: { completed: boolean; sectionKey: string | null }[],
): string {
  if (stage <= 1) return `/app/papers/${paperId}/stage/1`;
  const next = rows.find((row) => !row.completed && row.sectionKey);
  const base = `/app/papers/${paperId}/stage/${stage}`;
  return next?.sectionKey ? `${base}?section=${encodeURIComponent(next.sectionKey)}` : base;
}
