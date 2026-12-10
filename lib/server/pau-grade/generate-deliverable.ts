import "server-only";

import { buildHandGradedDocx } from "@/lib/pau-grade/hand-graded-docx";
import { buildHandGradedPdf } from "@/lib/pau-grade/hand-graded-pdf";
import { pauGradeInkChoice } from "@/lib/pau-grade/hand-graded-ink";
import { letterScaleSourceTexts, parseLetterGradeScale } from "@/lib/pau-grade/letter-scale";
import {
  buildHandGradedModel,
  handGradedStudentPaper,
} from "@/lib/pau-grade/hand-graded-model";
import {
  deliverableMatchesSnapshot,
  HAND_GRADED_RENDER_VERSION,
  type PauGradeDeliverableRecord,
} from "@/lib/pau-grade/deliverable-types";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import type { PaperPortal } from "@/lib/papers/load";
import { readPauGradeDeliverable, writePauGradeDeliverable } from "@/lib/server/pau-grade/deliverable-store";

function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

export async function generatePauGradeDeliverable(input: {
  paperId: string;
  userId: string;
  snapshot: PauGradeSnapshot;
  portal: PaperPortal;
  studentName: string | null;
}): Promise<PauGradeDeliverableRecord> {
  const ink = pauGradeInkChoice(input.snapshot.openSectionTitles);
  const sectionTexts = input.snapshot.sectionTexts ?? {};
  const studentPaper = handGradedStudentPaper({
    portalTitle: input.portal.paper.title || "Untitled paper",
    studentName: input.studentName,
    course: input.portal.requirements?.course.value || input.portal.paper.course,
    due: input.portal.requirements?.dueDate.value || input.portal.paper.due_date,
    citationStyle:
      input.portal.requirements?.citationStyle.value && input.portal.requirements.citationStyle.value !== "other"
        ? input.portal.requirements.citationStyle.value
        : input.portal.requirements?.citationStyleOther || input.portal.paper.citation_style,
    formattingRules: input.portal.requirements?.formattingRules.value ?? null,
    assignmentText: [input.portal.rawText, input.portal.paper.assignment_prompt ?? ""].filter(Boolean).join("\n"),
    sections: input.portal.sections.map((row) => ({
      key: row.key,
      title: row.title.replace(/\s+/g, " ").trim(),
      status: row.status,
    })),
    sectionTexts,
  });
  const letterScale = parseLetterGradeScale(letterScaleSourceTexts(input.portal.requirements));
  const model = buildHandGradedModel({
    snapshot: input.snapshot,
    paper: studentPaper,
    letterScale,
  });
  const existing = await readPauGradeDeliverable(input.paperId, input.userId);
  if (
    existing &&
    deliverableMatchesSnapshot(existing, input.snapshot.at) &&
    existing.docxBase64
  ) {
    return existing;
  }

  const generatedAt = Date.now();
  const base = {
    v: 1 as const,
    snapshotAt: input.snapshot.at,
    renderVersion: HAND_GRADED_RENDER_VERSION,
    ink: ink.ink,
    generatedAt,
  };

  const persist = async (record: PauGradeDeliverableRecord): Promise<PauGradeDeliverableRecord> => {
    const written = await writePauGradeDeliverable(input.paperId, input.userId, record);
    if (written.ok) return record;
    if (record.status === "failed") {
      return { ...record, error: written.error };
    }
    const failed: PauGradeDeliverableRecord = {
      ...base,
      status: "failed",
      error: written.error,
    };
    await writePauGradeDeliverable(input.paperId, input.userId, failed);
    return failed;
  };

  await persist({ ...base, status: "pending" });

  try {
    const pdf = await buildHandGradedPdf(model);
    const docx = buildHandGradedDocx(studentPaper, model);
    return await persist({
      ...base,
      status: "ready",
      pdfBase64: bytesToBase64(pdf),
      docxBase64: bytesToBase64(docx),
    });
  } catch (error) {
    return persist({
      ...base,
      status: "failed",
      error: error instanceof Error ? error.message : "PDF generation failed",
    });
  }
}