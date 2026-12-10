import { parseAssignmentCorpus } from "@/lib/assignment/parse";
import { emptyRequirements, extractedField, type AssignmentRequirements } from "@/lib/assignment/schema";

/** Parse optional rubric text into assignment requirements for Pau's Grade. */
export async function requirementsFromAiCheckerRubric(rubricText: string): Promise<AssignmentRequirements> {
  const trimmed = rubricText.trim();
  if (!trimmed) {
    const requirements = emptyRequirements();
    requirements.promptQuestion = extractedField(
      "Grade this student draft against general academic writing goals.",
      0.6,
      "ai-checker-general-goals",
    );
    return requirements;
  }
  const parsed = await parseAssignmentCorpus(trimmed, { mode: "demo" });
  return parsed.requirements;
}

export function rubricCriterionCount(requirements: AssignmentRequirements | null): number {
  return requirements?.rubricCriteria?.value?.length ?? 0;
}