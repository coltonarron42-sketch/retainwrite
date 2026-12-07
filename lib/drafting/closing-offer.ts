// SOP: coaching only, never generate submission text

import { sectionKindOf } from "@/lib/drafting/section-kind";
import type { GhostDraftStructure } from "@/lib/drafting/ghost-structure";
import { sectionIntentsCovered } from "@/lib/drafting/ghost-structure";

export const CLOSING_OFFER_MESSAGE =
  "Looks great. Ready to check for flow, or do you want to add something?";

export const CLOSING_PRIMARY_LABEL = "Check for flow";
export const CLOSING_SECONDARY_LABEL = "Add something";

/** Conclusion (or any section) is ready for the closing choice, not an auto-redirect. */
export function showClosingOffer(input: {
  sectionKey: string;
  kind: string;
  structure: GhostDraftStructure;
  sectionText: string;
  suppressPrompts: boolean;
}): boolean {
  if (input.suppressPrompts) return false;
  if (!sectionIntentsCovered(input.structure, input.sectionKey, input.sectionText)) return false;
  return true;
}

export function showConclusionClosingOffer(input: {
  sectionKey: string;
  kind: string;
  structure: GhostDraftStructure;
  sectionText: string;
  suppressPrompts: boolean;
}): boolean {
  if (sectionKindOf(input.kind) !== "conclusion") return false;
  return showClosingOffer(input);
}

/** Add something keeps drafting resume and hides Pau sentence prompts until the student asks. */
export function addSomethingChoice(): { screen: "drafting"; suppressPrompts: true } {
  return { screen: "drafting", suppressPrompts: true };
}

/** After Add something, never block flow checks when sentence count is satisfied. */
export function showFlowChecksLink(input: {
  sectionKey: string;
  kind: string;
  structure: GhostDraftStructure;
  sectionText: string;
  suppressPrompts: boolean;
}): boolean {
  if (!input.suppressPrompts) return false;
  if (sectionKindOf(input.kind) !== "conclusion") return false;
  return sectionIntentsCovered(input.structure, input.sectionKey, input.sectionText);
}