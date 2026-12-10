import type { AssignmentRequirements } from "@/lib/assignment/schema";

export const PAU_GENERAL_WRITING_CRITERION_DEFS = [
  { name: "Thesis", weight: 25 },
  { name: "Evidence", weight: 25 },
  { name: "Organization", weight: 25 },
  { name: "Mechanics", weight: 25 },
] as const;

export function isAiCheckerGeneralGoalsRequirements(requirements: AssignmentRequirements | null): boolean {
  return requirements?.promptQuestion?.rawEvidence === "ai-checker-general-goals";
}

export function mechanicsNoteFromDraftTexts(drafts: Record<string, string | null | undefined>): string {
  for (const text of Object.values(drafts)) {
    const trimmed = text?.replace(/\s+/g, " ").trim();
    if (!trimmed) continue;
    const sentence = trimmed.match(/[^.!?]+[.!?]/)?.[0]?.trim();
    if (sentence && sentence.length >= 12) {
      const cite = sentence.length > 72 ? `${sentence.slice(0, 72)}…` : sentence;
      return `Check mechanics in this line from your draft: "${cite}"`;
    }
  }
  return "Check punctuation and sentence clarity in your draft.";
}