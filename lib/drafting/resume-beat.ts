// Neutral drafting resume and section ordering helpers (no write-order locks).

import { sectionKindOf } from "@/lib/drafting/section-kind";
import type { LaterStep, ResumePointer } from "@/lib/papers/resume";
import {
  FLOW_CHECKS_TARGET,
  savedDraftProse,
  type DraftSectionRow,
} from "@/lib/papers/student-paper";

export type DraftScreen =
  | "zoomed_in"
  | "milestone"
  | "review_all"
  | "jump_edit"
  | "payoff";

export type DraftEvent =
  | "section_saved"
  | "ready_next"
  | "review"
  | "jump"
  | "back"
  | "conclusion_saved"
  | "ghost_tap";

export type DraftStepName = "opener" | "read" | "draft" | "tighten";

export type ResumeBeat = {
  stage: 5;
  sectionKey: string;
  step: string;
  paragraphKey: string;
};

const VALID_STEPS: readonly string[] = ["opener", "read", "draft", "tighten"];
const VALID_VIEWS: readonly string[] = [
  "zoomed_in",
  "milestone",
  "review_all",
  "jump_edit",
  "payoff",
];

export function advanceDraftView(current: DraftScreen, event: DraftEvent): DraftScreen {
  switch (current) {
    case "zoomed_in":
      if (event === "section_saved") return "milestone";
      if (event === "conclusion_saved") return "payoff";
      if (event === "ghost_tap") return "review_all";
      return current;
    case "milestone":
      if (event === "ready_next") return "zoomed_in";
      if (event === "review") return "review_all";
      return current;
    case "review_all":
      if (event === "jump") return "jump_edit";
      if (event === "ready_next") return "zoomed_in";
      return current;
    case "jump_edit":
      if (event === "back" || event === "section_saved") return "zoomed_in";
      return current;
    case "payoff":
      if (event === "jump") return "jump_edit";
      return current;
  }
}

export function formatResumeBeat(input: ResumeBeat): ResumeBeat {
  return input;
}

export function parseDraftResumeBeat(data: unknown): {
  sectionKey: string;
  step: DraftStepName;
  screen: DraftScreen;
} | null {
  if (typeof data !== "object" || data === null) return null;
  const obj = data as {
    screen?: unknown;
    resumeBeat?: { sectionKey?: unknown; step?: unknown };
  };
  const sectionKey = obj.resumeBeat?.sectionKey;
  const step = obj.resumeBeat?.step;
  const screen = obj.screen;
  if (!sectionKey || typeof sectionKey !== "string") return null;
  if (typeof step !== "string" || !VALID_STEPS.includes(step)) return null;
  if (typeof screen !== "string" || !VALID_VIEWS.includes(screen)) return null;
  return {
    sectionKey,
    step: step as DraftStepName,
    screen: screen as DraftScreen,
  };
}

export function formatDraftProgress(
  pos: number,
  total: number,
  ready: boolean,
): string | null {
  if (ready || total < 1) return null;
  return `Paragraph ${pos + 1} of ${total} in progress`;
}

export function orderConfirmedSections(sections: DraftSectionRow[]): DraftSectionRow[] {
  const ready = sections.filter(
    (row) => (row.status ?? "confirmed") === "confirmed" && row.key.trim().length > 0,
  );
  const bodyRows: DraftSectionRow[] = [];
  const introRows: DraftSectionRow[] = [];
  const endRows: DraftSectionRow[] = [];
  for (const row of ready) {
    const role = sectionKindOf(row.kind);
    if (role === "intro") introRows.push(row);
    else if (role === "conclusion") endRows.push(row);
    else bodyRows.push(row);
  }
  return [...bodyRows, ...introRows, ...endRows];
}

type DraftMap = Record<string, string | null | undefined>;
type OptResume = ResumePointer | null | undefined;

export function hasSavedDraftSentence(
  sections: DraftSectionRow[],
  drafts: DraftMap,
): boolean {
  return orderConfirmedSections(sections).some(
    (row) => savedDraftProse(drafts, row.key).trim().length > 0,
  );
}

export function pickDefaultSectionKey(input: {
  sections: DraftSectionRow[];
  drafts: DraftMap;
  resumeSectionKey?: null | string;
}): string | null {
  const ordered = orderConfirmedSections(input.sections);
  if (!ordered.length) return null;
  const resumed = input.resumeSectionKey?.trim();
  if (resumed && ordered.some((row) => row.key === resumed)) return resumed;
  const open = ordered.filter((row) => !savedDraftProse(input.drafts, row.key).trim())[0];
  return (open ?? ordered[0])?.key ?? null;
}

export function computeResumeAfterSave(input: {
  sections: DraftSectionRow[];
  drafts: DraftMap;
  savedSectionKey: string;
}): { stage: 5; sectionKey: string; screen: string } {
  const ordered = orderConfirmedSections(input.sections);
  const allSaved =
    ordered.length > 0 &&
    ordered.every((row) => savedDraftProse(input.drafts, row.key).trim().length > 0);
  if (allSaved) {
    return { stage: 5, sectionKey: input.savedSectionKey, screen: FLOW_CHECKS_TARGET };
  }
  const nextOpen = ordered.filter(
    (row) => !savedDraftProse(input.drafts, row.key).trim(),
  )[0];
  return {
    stage: 5,
    sectionKey: nextOpen?.key ?? input.savedSectionKey,
    screen: "drafting",
  };
}

export function continueDraftLabel(input: {
  resume?: OptResume;
  sections: DraftSectionRow[];
  drafts: DraftMap;
  hasDraftFlag?: boolean;
  laterStep?: LaterStep | null;
}): string {
  if (input.laterStep === "flow_checks") return "Continue flow checks";
  if (input.laterStep === "formatting") return "Continue formatting";
  if (input.laterStep === "export") return "Continue to export";
  if (input.laterStep === "pau_grade") return "Continue to Pau's grade";
  if (!input.laterStep && input.resume?.screen === FLOW_CHECKS_TARGET) return "Continue flow checks";
  const onDraftScreen = input.resume?.screen === "drafting";
  const active =
    Boolean(input.hasDraftFlag) ||
    onDraftScreen ||
    hasSavedDraftSentence(input.sections, input.drafts);
  return active ? "Continue drafting" : "Start drafting";
}

export function canShowContinueDraft(input: {
  sections: DraftSectionRow[];
  drafts: DraftMap;
  hasDraftFlag?: boolean;
  resume?: OptResume;
  listStatus: string;
}): boolean {
  if (input.sections.length === 0) return false;
  return (
    input.listStatus === "Ready" ||
    input.listStatus === "Drafting" ||
    input.listStatus === "Flow checks" ||
    input.listStatus === "Formatting" ||
    input.listStatus === "Export"
  );
}

export function resolveDraftFocusSection(input: {
  sections: DraftSectionRow[];
  drafts: DraftMap;
  resume?: OptResume;
  requestedSection?: string | null;
}): string | null {
  const ordered = orderConfirmedSections(input.sections);
  if (!ordered.length) return null;
  const requested = input.requestedSection?.trim();
  if (requested && ordered.some((row) => row.key === requested)) return requested;
  return pickDefaultSectionKey({
    sections: input.sections,
    drafts: input.drafts,
    resumeSectionKey: input.resume?.sectionKey ?? null,
  });
}

export function continueDraftTarget(
  paperId: string,
  input: {
    sections: DraftSectionRow[];
    drafts: DraftMap;
    resume?: OptResume;
  },
): string {
  const key = resolveDraftFocusSection(input);
  if (!key) return `/app/papers/${paperId}/chat?mode=coach`;
  return `/app/papers/${paperId}/chat?mode=coach&section=${encodeURIComponent(key)}`;
}
