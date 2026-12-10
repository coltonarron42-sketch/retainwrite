// SOP: coaching only, never generate submission text

import type { FlowAnalysis } from "@/lib/flow-checks/types";
import { changedSectionKeys } from "@/lib/papers/section-text-hash";
import { studentDraftText } from "@/lib/drafting/write-order";

/**
 * Chunk 4 / design PDF p16 #17: offer one more flow check at export when saved
 * section text changed since the last flow analysis. Pau's Grade does not
 * update flow analysis, so a grade-only visit still leaves this true.
 */
export function shouldOfferExportFlowCheck(input: {
  analysis: FlowAnalysis | null;
  currentHashes: Record<string, string>;
  sections: { key: string; status?: string | null }[];
  drafts: Record<string, string | null | undefined>;
}): boolean {
  if (!hasAnySavedSectionText(input.sections, input.drafts)) return false;
  if (!input.analysis) return true;
  if (!input.analysis.sectionHashes) return true;
  return changedSectionKeys(input.analysis.sectionHashes, input.currentHashes).length > 0;
}

export function hasAnySavedSectionText(
  sections: { key: string; status?: string | null }[],
  drafts: Record<string, string | null | undefined>,
): boolean {
  return sections
    .filter((row) => (row.status ?? "confirmed") === "confirmed")
    .some((row) => studentDraftText(drafts, row.key).trim().length > 0);
}