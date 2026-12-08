// SOP: coaching only, never generate submission text

import { textMatchesCoachingExample } from "@/lib/flow-checks/example-paste-guard";

export const COACHING_PASTE_SAVE_ERROR =
  "Let's do this in your own words. You can't just copy my example.";

/** Committed section text (`draft:intro`) or in-progress wip (`draft:intro:wip`). */
export function isStudentSectionDraftField(fieldKey: string): boolean {
  if (!fieldKey.startsWith("draft:")) return false;
  const rest = fieldKey.slice("draft:".length);
  if (!rest) return false;
  if (rest.endsWith(":wip")) return rest.length > ":wip".length;
  return !rest.includes(":");
}

export function validateSectionDraftAutosave(input: {
  fieldKey: string;
  text: string;
  blocklist: string[];
}): { ok: true } | { ok: false; error: string } {
  if (!isStudentSectionDraftField(input.fieldKey)) return { ok: true };
  if (!input.blocklist.length) return { ok: true };
  if (!textMatchesCoachingExample(input.text, input.blocklist)) return { ok: true };
  return { ok: false, error: COACHING_PASTE_SAVE_ERROR };
}