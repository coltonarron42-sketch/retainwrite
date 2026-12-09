// SOP: coaching only, never generate submission text

import type { ResumePointer } from "@/lib/papers/resume";
import {
  defaultDraftSectionKey,
  draftingInProgress,
  firstBodyDraftKey,
  FLOW_CHECKS_SCREEN,
  type DraftSectionRow,
} from "@/lib/drafting/write-order";

function draftingSessionStarted(input: {
  sections: DraftSectionRow[];
  drafts: Record<string, string | null | undefined>;
  resume?: ResumePointer | null;
}): boolean {
  return (
    draftingInProgress(input.sections, input.drafts) ||
    input.resume?.screen === "drafting" ||
    input.resume?.screen === FLOW_CHECKS_SCREEN
  );
}

export function continueDraftingLabel(input: {
  resume?: ResumePointer | null;
  sections: DraftSectionRow[];
  drafts: Record<string, string | null | undefined>;
  hasDraftFlag?: boolean;
}): string {
  if (input.resume?.screen === FLOW_CHECKS_SCREEN) return "Continue flow checks";
  const started =
    input.hasDraftFlag ||
    input.resume?.screen === "drafting" ||
    draftingInProgress(input.sections, input.drafts);
  return started ? "Continue drafting" : "Start drafting";
}

export function showContinueDrafting(input: {
  sections: DraftSectionRow[];
  drafts: Record<string, string | null | undefined>;
  hasDraftFlag?: boolean;
  resume?: ResumePointer | null;
  listStatus: string;
}): boolean {
  if (!input.sections.length) return false;
  if (
    input.listStatus !== "Ready" &&
    input.listStatus !== "Drafting" &&
    input.listStatus !== "Flow checks"
  ) {
    return false;
  }
  return true;
}

export function continueDraftingHref(paperId: string, input: {
  sections: DraftSectionRow[];
  drafts: Record<string, string | null | undefined>;
  resume?: ResumePointer | null;
}): string {
  if (input.resume?.screen === FLOW_CHECKS_SCREEN) {
    return `/app/papers/${paperId}/flow-checks`;
  }
  const started = draftingSessionStarted(input);
  let key = defaultDraftSectionKey({
    sections: input.sections,
    drafts: input.drafts,
    resumeSectionKey: started ? input.resume?.sectionKey : null,
  });
  if (!started) {
    key = firstBodyDraftKey(input.sections, input.drafts) ?? key;
  }
  if (!key) return `/app/papers/${paperId}`;
  return `/app/papers/${paperId}/draft?section=${encodeURIComponent(key)}`;
}