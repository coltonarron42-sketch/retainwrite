// SOP: coaching only, never generate submission text

import { savedDraftProse as studentDraftText } from "@/lib/papers/student-paper";
import type { PauGradeSectionResult } from "@/lib/pau-grade/types";

export function pauGradeOverallReasoning(input: {
  modelReasoning?: string | null;
  sections: PauGradeSectionResult[];
  drafts: Record<string, string | null | undefined>;
}): string {
  const empty = input.sections.filter((row) => !studentDraftText(input.drafts, row.sectionKey).trim());
  if (!empty.length) {
    return input.modelReasoning?.trim() || "Graded on your written sections.";
  }
  const names = empty.map((row) => row.title.replace(/\s+/g, " ").trim()).filter(Boolean);
  const named = names.map((name) => `Your ${name} is empty (0%).`).join(" ");
  const model = input.modelReasoning?.trim();
  if (!model) {
    return `Graded section by section. ${named} Add your own words in empty sections; other sections are scored on text you saved.`;
  }
  return `Graded section by section. ${named} Other sections are scored on the text you saved.`;
}