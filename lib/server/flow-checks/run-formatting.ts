import "server-only";

import { backfillReadingsFromContext } from "@/lib/flow-checks/reading-backfill";
import {
  buildFlowFormattingResult,
  type CitationOverride,
  type SavedReading,
} from "@/lib/flow-checks/formatting";
import { normalizeSavedReading } from "@/lib/flow-checks/reading-details";
import { intakeSourceChecksByUrl } from "@/lib/intake/reading-source-check-sync";
import { intakeSourceCheckCacheKey, normalizeIntakeSourceCheckCache } from "@/lib/intake/source-check-types";
import {
  loadSourceTextsForReadings,
  sourceTextCacheKey,
  sourceTextMap,
  type SourceTextCache,
} from "@/lib/flow-checks/source-text";
import { exportPaperTitle } from "@/lib/assignment/paper-title";
import { headingInstructorForFormatting, trustedInstructorName } from "@/lib/assignment/instructor";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import {
  INTAKE_CHAT_KEY as CONFIRM_CHAT_FIELD,
  readConfirmTurns as parseConfirmTurns,
} from "@/lib/stage1/source-capture";
import type { loadPaperPortal } from "@/lib/papers/load";

type Portal = NonNullable<Awaited<ReturnType<typeof loadPaperPortal>>>;

type SaveRow = { field_key?: string | null; draft_text?: string | null };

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
        origin: row.origin,
      }),
    );
  }
  return out;
}

function readSourceTextCache(saves: SaveRow[] | null | undefined, paperId: string): SourceTextCache | null {
  const key = sourceTextCacheKey(paperId);
  const row = (saves ?? []).find((r) => r.field_key === key);
  if (!row?.draft_text) return null;
  try {
    return JSON.parse(row.draft_text) as SourceTextCache;
  } catch {
    return null;
  }
}

export async function buildFormattingForPortal(
  portal: Portal,
  studentName: string | null,
  input?: {
    saves?: SaveRow[];
    paperId?: string;
    userId?: string;
    citationOverrides?: CitationOverride[];
    readingDetailPatches?: { title: string; author?: string; year?: string; url?: string }[];
    headingDetailPatches?: { studentName?: string; instructorName?: string; due?: string };
    citationStyleOverride?: string | null;
    applyTitlePage?: boolean;
    applyInTextCitations?: boolean;
    applyBibliography?: boolean;
  },
) {
  const paperId = input?.paperId ?? portal.paper.id;
  const saves = input?.saves ?? [];
  const confirmRaw = saves.find((row) => row.field_key === CONFIRM_CHAT_FIELD)?.draft_text;
  const confirmTurns = parseConfirmTurns(confirmRaw ?? null);
  const assignmentText = [portal.rawText, portal.paper.assignment_prompt ?? ""].filter(Boolean).join("\n");
  const savedSources = readingsFromRequirements(portal.requirements);
  const readings = backfillReadingsFromContext({
    readings: savedSources,
    assignmentText,
    confirmTurns,
  });
  const cache = readSourceTextCache(saves, paperId);
  const checkRow = saves.find((row) => row.field_key === intakeSourceCheckCacheKey(paperId))?.draft_text;
  let intakeChecksByUrl: ReturnType<typeof intakeSourceChecksByUrl> | undefined;
  if (checkRow) {
    try {
      intakeChecksByUrl = intakeSourceChecksByUrl(normalizeIntakeSourceCheckCache(JSON.parse(checkRow)));
    } catch {
      intakeChecksByUrl = undefined;
    }
  }
  const loaded = await loadSourceTextsForReadings({ readings, cache, intakeChecksByUrl });
  const rules = portal.requirements?.formattingRules.value ?? null;
  const style =
    input?.citationStyleOverride?.trim() ||
    (portal.requirements?.citationStyle.value && portal.requirements.citationStyle.value !== "other"
      ? portal.requirements.citationStyle.value
      : portal.requirements?.citationStyleOther || portal.paper.citation_style);
  const exportTitle = exportPaperTitle({
    storedTitle: portal.paper.title,
    assignmentSheet: assignmentText,
    topicValue: portal.requirements?.topic.value,
    promptValue: portal.requirements?.promptQuestion.value,
    topicSource: portal.requirements?.topic.source,
  });
  const extractedInstructor = portal.requirements?.instructor?.value ?? null;
  const instructorName = trustedInstructorName(assignmentText, extractedInstructor);
  const headingPatches = input?.headingDetailPatches;
  const sanitizedHeading = headingPatches
    ? {
        studentName: headingPatches.studentName?.trim() || undefined,
        due: headingPatches.due?.trim() || undefined,
        instructorName: headingInstructorForFormatting({
          sheetText: assignmentText,
          extractedInstructor,
          studentInstructor: headingPatches.instructorName,
        }),
      }
    : headingPatches;
  const result = buildFlowFormattingResult({
    title: exportTitle,
    studentName,
    instructorName,
    course: portal.requirements?.course.value || portal.paper.course,
    due: portal.requirements?.dueDate.value || portal.paper.due_date,
    citationStyle: style,
    formattingRules: rules,
    assignmentText,
    sections: portal.sections.map((section) => ({
      key: section.key,
      title: section.title.replace(/\s+/g, " ").trim(),
      ideas: section.ideas,
      status: section.status,
    })),
    drafts: portal.drafts,
    readings,
    savedSources,
    intakeChecksByUrl,
    sourceTexts: sourceTextMap(loaded, readings),
    citationOverrides: input?.citationOverrides,
    readingDetailPatches: input?.readingDetailPatches,
    headingDetailPatches: sanitizedHeading,
    applyTitlePage: input?.applyTitlePage,
    applyInTextCitations: input?.applyInTextCitations,
    applyBibliography: input?.applyBibliography,
  });
  return { formatting: result, sourceTextCache: loaded };
}