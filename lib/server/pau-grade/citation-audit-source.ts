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
export async function citationAuditCorpusForGrade(input: {
  portal: Portal;
  studentName: string | null;
  saves?: { field_key: string; draft_text: string | null }[];
}) {
  const { formatting } = await buildFormattingForPortal(input.portal, input.studentName, {
    saves: input.saves,
    paperId: input.portal.paper.id,
  });
  const readings = readingsFromRequirements(input.portal.requirements);
  const { bodyTexts } = bodySectionsFromStudentPaper(formatting.paper.sections);
  const bibliography = enrichBibliographyForAudit(formatting.bibliography, readings);
  return { bodyTexts, bibliography };
}