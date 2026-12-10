import "server-only";

import { buildHandGradedDocx } from "@/lib/pau-grade/hand-graded-docx";
import { buildHandGradedPdf } from "@/lib/pau-grade/hand-graded-pdf";
import { letterScaleSourceTexts, parseLetterGradeScale } from "@/lib/pau-grade/letter-scale";
import {
  buildHandGradedModel,
  handGradedStudentPaper,
} from "@/lib/pau-grade/hand-graded-model";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import type { AiCheckerDraftSection } from "@/lib/ai-checker/split-draft";

function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

export async function buildAiCheckerHandGradedFiles(input: {
  snapshot: PauGradeSnapshot;
  sections: AiCheckerDraftSection[];
  drafts: Record<string, string>;
  requirements: AssignmentRequirements | null;
  assignmentCorpus: string;
}): Promise<{ pdfBase64: string; docxBase64: string }> {
  const sectionTexts = Object.fromEntries(
    input.sections.map((section) => [section.key, (input.drafts[section.key] ?? "").trim()]),
  );
  const studentPaper = handGradedStudentPaper({
    portalTitle: "AI Checker draft",
    studentName: null,
    course: null,
    due: null,
    citationStyle: input.requirements?.citationStyle?.value ?? null,
    formattingRules: input.requirements?.formattingRules?.value ?? null,
    assignmentText: input.assignmentCorpus,
    sections: input.sections.map((row) => ({ key: row.key, title: row.title, status: row.status })),
    sectionTexts,
  });
  const letterScale = parseLetterGradeScale(letterScaleSourceTexts(input.requirements));
  const model = buildHandGradedModel({
    snapshot: input.snapshot,
    paper: studentPaper,
    letterScale,
  });
  const pdf = await buildHandGradedPdf(model);
  const docx = buildHandGradedDocx(studentPaper, model);
  return { pdfBase64: bytesToBase64(pdf), docxBase64: bytesToBase64(docx) };
}