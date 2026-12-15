import { laterStepFor, type LaterStep, type ResumePointer } from "@/lib/papers/resume";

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
  opts?: { hasDraft?: boolean; emptySection?: boolean; allSectionsDone?: boolean },
): string {
  const screen = paper.resume?.screen ?? "";
  if (opts?.emptySection) return "Drafting";
  if (screen === "flow_checks") return "Flow checks";
  if (screen === "pau_grade") return "Pau's grade";
  if (screen === "ready") {
    if (opts?.allSectionsDone === true) return "Drafting";
    if (opts?.allSectionsDone === false) {
      if (opts?.hasDraft) return "Drafting";
      if (paper.current_stage <= 1) return "Assignment";
      if (paper.current_stage === 2) return "Research";
      return "Drafting";
    }
    return "Ready";
  }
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

type PaperStatusInput = {
  current_stage: number;
  resume?: Pick<ResumePointer, "screen"> | null;
  has_draft?: boolean;
  hasDraft?: boolean;
  empty_titles?: string[];
  emptySection?: boolean;
  flow_progress_raw?: string | null;
  all_sections_done?: boolean;
};

const LATER_STEP_LABELS: Record<LaterStep, string> = {
  drafting: "Drafting",
  flow_checks: "Flow checks",
  formatting: "Formatting",
  export: "Export",
  pau_grade: "Pau's grade",
};

/** Single later-step resolver shared by My Papers, PaperHome, and action buttons. */
export function paperLaterStep(paper: PaperStatusInput): LaterStep | null {
  const hasDraft = Boolean(paper.has_draft ?? paper.hasDraft);
  const emptySection = Boolean(paper.emptySection ?? paper.empty_titles?.length);
  return laterStepFor({
    currentStage: paper.current_stage,
    resumeScreen: paper.resume?.screen ?? null,
    flowProgressRaw: paper.flow_progress_raw ?? null,
    hasDrafts: hasDraft,
    emptySection,
    allSectionsDone: paper.all_sections_done,
  });
}

/** My Papers status label that resolves post-lock steps from the flow_checks row. */
export function paperListLaterStatus(paper: PaperStatusInput): string {
  const hasDraft = Boolean(paper.has_draft ?? paper.hasDraft);
  const emptySection = Boolean(paper.emptySection ?? paper.empty_titles?.length);
  const step = paperLaterStep(paper);
  if (step) return LATER_STEP_LABELS[step];
  return paperListStatus(paper, {
    hasDraft,
    emptySection,
    allSectionsDone: paper.all_sections_done,
  });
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
  // #498 follow-up: coming back through "Continue coaching" is a return to the paper, so the chat greets.
  if (stage <= 1) return `/app/papers/${paperId}/chat?welcome=1`;
  if (stage >= 3) return `/app/papers/${paperId}`;
  const next = rows.find((row) => !row.completed && row.sectionKey);
  const base = `/app/papers/${paperId}/chat`;
  return next?.sectionKey ? `${base}?section=${encodeURIComponent(next.sectionKey)}&welcome=1` : `${base}?welcome=1`;
}
