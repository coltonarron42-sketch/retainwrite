import "server-only";

import { parseFlowProgress } from "@/lib/flow-checks/progress";
import type { BibliographyEntry } from "@/lib/flow-checks/formatting";
import { buildFlowFormattingResult } from "@/lib/flow-checks/formatting";
import { bodySectionsFromStudentPaper } from "@/lib/pau-grade/citation-audit";
import type { loadPaperPortal } from "@/lib/papers/load";
import { buildFormattingForPortal, readingsFromRequirements } from "@/lib/server/flow-checks/run-formatting";

type Portal = NonNullable<Awaited<ReturnType<typeof loadPaperPortal>>>;

export function flowProgressFromSaves(saves: { field_key: string; draft_text: string | null }[]): ReturnType<typeof parseFlowProgress> {
  const row = saves.find((entry) => entry.field_key === "flow_checks");
  return parseFlowProgress(row?.draft_text);
}

export function citationAuditCorpusForGrade(input: {
  portal: Portal;
  studentName: string | null;
  formattingConfirmed: boolean;
}): { bodyTexts: string[]; bibliography: BibliographyEntry[] } {
  let paperSections: { title: string; text: string }[];
  let bibliography: BibliographyEntry[];

  if (input.formattingConfirmed) {
    const formatted = buildFormattingForPortal(input.portal, input.studentName);
    paperSections = formatted.paper.sections;
    bibliography = formatted.bibliography;
  } else {
    const rules = input.portal.requirements?.formattingRules.value ?? null;
    const style =
      input.portal.requirements?.citationStyle.value &&
      input.portal.requirements.citationStyle.value !== "other"
        ? input.portal.requirements.citationStyle.value
        : input.portal.requirements?.citationStyleOther || input.portal.paper.citation_style;
    const built = buildFlowFormattingResult({
      title: input.portal.paper.title,
      studentName: input.studentName,
      course: input.portal.requirements?.course.value || input.portal.paper.course,
      due: input.portal.requirements?.dueDate.value || input.portal.paper.due_date,
      citationStyle: style,
      formattingRules: rules,
      assignmentText: [input.portal.rawText, input.portal.paper.assignment_prompt ?? ""].filter(Boolean).join("\n"),
      sections: input.portal.sections.map((section) => ({
        key: section.key,
        title: section.title.replace(/\s+/g, " ").trim(),
        ideas: section.ideas,
        status: section.status,
      })),
      drafts: input.portal.drafts,
      readings: readingsFromRequirements(input.portal.requirements),
    });
    paperSections = built.paper.sections;
    bibliography = built.bibliography;
  }

  const { bodyTexts } = bodySectionsFromStudentPaper(paperSections);
  return { bodyTexts, bibliography };
}