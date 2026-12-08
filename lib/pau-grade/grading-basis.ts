import type { AssignmentRequirements } from "@/lib/assignment/schema";
import type { PauGradeBasis } from "@/lib/pau-grade/types";

export function gradingBasisFromRequirements(requirements: AssignmentRequirements | null): {
  basis: PauGradeBasis;
  rubricLines: string[];
  goalLines: string[];
} {
  const criteria = requirements?.rubricCriteria?.value ?? [];
  const rubricLines = criteria
    .map((row) => {
      const weight = row.weight != null ? ` (${row.weight})` : "";
      return `${row.name}${weight}: ${row.notes ?? ""}`.trim();
    })
    .filter(Boolean);
  if (rubricLines.length >= 2) {
    return { basis: "rubric", rubricLines, goalLines: [] };
  }
  const goals: string[] = [];
  const topic = requirements?.topic?.value?.trim();
  const prompt = requirements?.promptQuestion?.value?.trim();
  const length = requirements?.length?.value;
  if (topic) goals.push(`Topic: ${topic}`);
  if (prompt) goals.push(`Assignment question: ${prompt}`);
  if (length?.wordsMin) goals.push(`Length target: about ${length.wordsMin} words`);
  return { basis: "student_goals", rubricLines: [], goalLines: goals.length ? goals : ["What the student said the paper should do at intake."] };
}