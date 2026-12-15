import type { AssignmentRequirements } from "@/lib/assignment/schema";
import {
  mechanicsIssueFromDraftTexts,
  mechanicsNoteFromDraftTexts,
  mechanicsWorksFromDraftTexts,
} from "@/lib/pau-grade/mechanics-draft-note";

export { mechanicsIssueFromDraftTexts, mechanicsNoteFromDraftTexts, mechanicsWorksFromDraftTexts };

export const PAU_GENERAL_WRITING_CRITERION_DEFS = [
  { name: "Thesis", weight: 25 },
  { name: "Evidence", weight: 25 },
  { name: "Organization", weight: 25 },
  { name: "Mechanics", weight: 25 },
] as const;

export function isAiCheckerGeneralGoalsRequirements(requirements: AssignmentRequirements | null): boolean {
  return requirements?.promptQuestion?.rawEvidence === "ai-checker-general-goals";
}
