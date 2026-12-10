import type { AssignmentRequirements } from "@/lib/assignment/schema";
import type { PauGradeCriterionResult } from "@/lib/pau-grade/types";

export function rubricCriterionNamesInOrder(requirements: AssignmentRequirements | null): string[] {
  return (requirements?.rubricCriteria?.value ?? []).map((row) => row.name.trim()).filter(Boolean);
}

/** One row per rubric criterion name, in rubric order (grade boundary). */
export function dedupeCriteriaToRubricOrder(
  criteria: PauGradeCriterionResult[] | undefined,
  requirements: AssignmentRequirements | null,
): PauGradeCriterionResult[] | undefined {
  const rubricNames = rubricCriterionNamesInOrder(requirements);
  if (!criteria?.length) return criteria;
  if (rubricNames.length < 2) return criteria;
  const byName = new Map<string, PauGradeCriterionResult>();
  for (const row of criteria) {
    if (!byName.has(row.name)) byName.set(row.name, row);
  }
  const ordered = rubricNames
    .map((name) => byName.get(name))
    .filter((row): row is PauGradeCriterionResult => row != null);
  return ordered.length ? ordered : criteria;
}

/** View safety net: first row wins per criterion name. */
export function dedupeCriteriaByNameForDisplay(criteria: PauGradeCriterionResult[]): PauGradeCriterionResult[] {
  const seen = new Set<string>();
  const out: PauGradeCriterionResult[] = [];
  for (const row of criteria) {
    if (seen.has(row.name)) continue;
    seen.add(row.name);
    out.push(row);
  }
  return out;
}