import "server-only";

import { buildFlowFormattingResult, type SavedReading } from "@/lib/flow-checks/formatting";
import { normalizeSavedReading } from "@/lib/flow-checks/reading-details";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import type { loadPaperPortal } from "@/lib/papers/load";

type Portal = NonNullable<Awaited<ReturnType<typeof loadPaperPortal>>>;

export function readingsFromRequirements(requirements: AssignmentRequirements | null): SavedReading[] {
  const list = [
    ...(requirements?.providedReadings.value ?? []),
    ...(requirements?.providedSources?.value ?? []),
  ];
  const seen = new Set<string>();
  const out: SavedReading[] = [];
  for (const row of list) {
    const title = (row.title ?? "").replace(/\s+/g, " ").trim();
    if (!title) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(
      normalizeSavedReading({
        title,
        url: row.url ?? null,
        notes: row.notes ?? null,
        author: row.author,
        year: row.year,
        extraUrls: row.extraUrls,
      }),
    );
  }
  return out;
}

export function buildFormattingForPortal(portal: Portal, studentName: string | null) {
  const rules = portal.requirements?.formattingRules.value ?? null;
  const style =
    portal.requirements?.citationStyle.value && portal.requirements.citationStyle.value !== "other"
      ? portal.requirements.citationStyle.value
      : portal.requirements?.citationStyleOther || portal.paper.citation_style;
  return buildFlowFormattingResult({
    title: portal.paper.title,
    studentName,
    course: portal.requirements?.course.value || portal.paper.course,
    due: portal.requirements?.dueDate.value || portal.paper.due_date,
    citationStyle: style,
    formattingRules: rules,
    assignmentText: [portal.rawText, portal.paper.assignment_prompt ?? ""].filter(Boolean).join("\n"),
    sections: portal.sections.map((section) => ({
      key: section.key,
      title: section.title.replace(/\s+/g, " ").trim(),
      ideas: section.ideas,
      status: section.status,
    })),
    drafts: portal.drafts,
    readings: readingsFromRequirements(portal.requirements),
  });
}