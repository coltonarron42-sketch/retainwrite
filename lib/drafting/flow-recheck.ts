// SOP: coaching only, never generate submission text

import { savedDraftProse as studentDraftText } from "@/lib/papers/student-paper";

export function allConfirmedSectionsHaveSavedText(
  sections: { key: string; status?: string | null }[],
  drafts: Record<string, string | null | undefined>,
): boolean {
  const confirmed = sections.filter((row) => (row.status ?? "confirmed") === "confirmed");
  if (!confirmed.length) return false;
  return confirmed.every((row) => studentDraftText(drafts, row.key).length > 0);
}

/** Student can open flow checks after a prior pass or when every section has saved text. */
export function flowChecksPortalOpen(input: {
  resumeScreen?: string | null;
  hasStoredAnalysis: boolean;
  sections: { key: string; status?: string | null }[];
  drafts: Record<string, string | null | undefined>;
}): boolean {
  if (input.resumeScreen === "flow_checks") return true;
  if (input.hasStoredAnalysis) return true;
  return allConfirmedSectionsHaveSavedText(input.sections, input.drafts);
}

/** Show Check for flow while drafting after edits when re-check is allowed. */
export function showDraftingFlowRecheck(input: {
  focusSection: string | null;
  sections: { key: string; status?: string | null }[];
  drafts: Record<string, string | null | undefined>;
  hasStoredAnalysis: boolean;
  sectionHasText: boolean;
}): boolean {
  if (!input.focusSection) return false;
  if (!input.sectionHasText && !input.hasStoredAnalysis) return false;
  return input.hasStoredAnalysis || allConfirmedSectionsHaveSavedText(input.sections, input.drafts);
}