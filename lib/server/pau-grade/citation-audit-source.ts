import "server-only";

import { parseFlowProgress } from "@/lib/flow-checks/progress";
import {
  bodySectionsFromStudentPaper,
  enrichBibliographyForAudit,
} from "@/lib/pau-grade/citation-audit";
import type { loadPaperPortal } from "@/lib/papers/load";
import { buildFormattingForPortal, readingsFromRequirements } from "@/lib/server/flow-checks/run-formatting";

type Portal = NonNullable<Awaited<ReturnType<typeof loadPaperPortal>>>;

export function flowProgressFromSaves(saves: { field_key: string; draft_text: string | null }[]): ReturnType<typeof parseFlowProgress> {
  const row = saves.find((entry) => entry.field_key === "flow_checks");
  return parseFlowProgress(row?.draft_text);
}

/** Rebuild formatted prose and bibliography from current drafts and saved readings. */
export function citationAuditCorpusForGrade(input: {
  portal: Portal;
  studentName: string | null;
}) {
  const formatted = buildFormattingForPortal(input.portal, input.studentName);
  const readings = readingsFromRequirements(input.portal.requirements);
  const { bodyTexts } = bodySectionsFromStudentPaper(formatted.paper.sections);
  const bibliography = enrichBibliographyForAudit(formatted.bibliography, readings);
  return { bodyTexts, bibliography };
}