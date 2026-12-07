import type { ResumePointer } from "@/lib/papers/resume";

/**
 * Eyebrow on Edit this section. A Ready paper keeps the Ready label.
 * Drafting is only the status when the paper is actually in drafting.
 */
export function editPageLabel(
  paper: { current_stage: number; resume?: Pick<ResumePointer, "screen"> | null },
  opts?: { hasDraft?: boolean; emptySection?: boolean },
): string {
  return paperListStatus(paper, opts);
}

/** A plain status for My Papers. "Ready" is only set when the student finishes. */
export function paperListStatus(
  paper: { current_stage: number; resume?: Pick<ResumePointer, "screen"> | null },
  opts?: { hasDraft?: boolean; emptySection?: boolean },
): string {
  const screen = paper.resume?.screen ?? "";
  if (opts?.emptySection) return "Drafting";
  if (screen === "flow_checks") return "Flow checks";
  if (screen === "pau_grade") return "Pau's grade";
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
  return "Drafting";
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
  if (stage >= 3) return `/app/papers/${paperId}`;
  const next = rows.find((row) => !row.completed && row.sectionKey);
  const base = `/app/papers/${paperId}/stage/${stage}`;
  return next?.sectionKey ? `${base}?section=${encodeURIComponent(next.sectionKey)}` : base;
}
