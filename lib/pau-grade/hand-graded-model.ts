// SOP: coaching only, never generate submission text

import {
  HAND_GRADED_ESTIMATED_NOT_OFFICIAL,
  HAND_GRADED_FEEDBACK_SUMMARY_TITLE,
  HAND_GRADED_RUBRIC_SUMMARY_TITLE,
} from "@/lib/pau-grade/hand-graded-copy";
import { type PauGradeInkChoice, pauGradeInkChoice } from "@/lib/pau-grade/hand-graded-ink";
import type { PauGradeCriterionResult, PauGradeSnapshot } from "@/lib/pau-grade/types";
import { studentPaperFromSaved, type StudentPaper } from "@/lib/papers/student-paper";

export type HandGradedLineAnnotation = {
  text: string;
  gutterNote?: string;
  highlight?: boolean;
  underline?: boolean;
  showStar?: boolean;
  showSmiley?: boolean;
  showCheck?: boolean;
  paragraphGapAfter?: boolean;
};

export type HandGradedSectionBlock = {
  title: string;
  lines: HandGradedLineAnnotation[];
};

export type HandGradedRubricRow = PauGradeCriterionResult & {
  pointsEarned: number;
  pointsMax: number;
};

export type HandGradedModel = {
  paperTitle: string;
  headingBlock: string[];
  ink: PauGradeInkChoice;
  letterGrade: string | null;
  totalPercent: number;
  rubricPointTotal: { earned: number; max: number };
  estimatedLine: string;
  blueNote: string | null;
  sections: HandGradedSectionBlock[];
  rubricTitle: string;
  rubricRows: HandGradedRubricRow[];
  feedbackTitle: string;
  feedbackParagraphs: string[];
};

function wrapWords(text: string, width = 68): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > width && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function gutterFromCriterion(row: PauGradeCriterionResult): string {
  const parts = [row.works, row.missing, row.why].map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean);
  return parts.join(" ");
}

function rubricRowsWithPoints(criteria: PauGradeCriterionResult[]): HandGradedRubricRow[] {
  return criteria.map((row) => ({
    ...row,
    pointsMax: row.weight,
    pointsEarned: Math.round((row.scorePercent / 100) * row.weight),
  }));
}

function sectionLinesWithAnnotations(
  text: string,
  related: PauGradeCriterionResult[],
): HandGradedLineAnnotation[] {
  const paras = text.split(/\n\n+/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
  const lines: HandGradedLineAnnotation[] = [];
  for (let p = 0; p < paras.length; p += 1) {
    const wrapped = wrapWords(paras[p]!);
    wrapped.forEach((row, idx) => {
      lines.push({ text: row });
      if (idx === 0 && p === 0 && related.some((c) => c.highlight === "strength")) {
        const last = lines[lines.length - 1]!;
        last.showStar = true;
        last.showSmiley = true;
        last.showCheck = true;
      }
    });
    if (p < paras.length - 1 && lines.length) {
      lines[lines.length - 1]!.paragraphGapAfter = true;
    }
  }
  if (!lines.length) {
    lines.push({ text: "(No saved text in this section at grade time.)" });
  }

  related.slice(0, 2).forEach((row, noteIndex) => {
    const targetIdx = Math.min(noteIndex * 2, lines.length - 1);
    const target = lines[targetIdx]!;
    target.gutterNote = gutterFromCriterion(row);
    if (row.highlight === "biggest_opportunity") {
      target.highlight = true;
      target.underline = true;
    }
  });

  return lines;
}

export function handGradedStudentPaper(input: {
  portalTitle: string;
  studentName: string | null;
  course: string | null;
  due: string | null;
  citationStyle: string | null;
  formattingRules: string[] | null | undefined;
  assignmentText: string;
  sections: { key: string; title: string; status?: string | null }[];
  sectionTexts: Record<string, string>;
}): StudentPaper {
  return studentPaperFromSaved({
    title: input.portalTitle,
    studentName: input.studentName,
    course: input.course,
    due: input.due,
    citationStyle: input.citationStyle,
    formattingRules: input.formattingRules,
    assignmentText: input.assignmentText,
    sections: input.sections.map((row) => ({
      key: row.key,
      title: row.title,
      ideas: [],
      status: row.status ?? "confirmed",
    })),
    drafts: input.sectionTexts,
    studentSavedOnly: true,
  });
}

export function buildHandGradedModel(input: {
  snapshot: PauGradeSnapshot;
  paper: StudentPaper;
}): HandGradedModel {
  const { snapshot, paper } = input;
  const ink = pauGradeInkChoice(snapshot.openSectionTitles);
  const criteria = snapshot.criteria ?? [];
  const rubricRows = rubricRowsWithPoints(criteria);
  const earned = rubricRows.reduce((sum, row) => sum + row.pointsEarned, 0);
  const max = rubricRows.reduce((sum, row) => sum + row.pointsMax, 0);
  const sections: HandGradedSectionBlock[] = [];

  for (const section of paper.sections) {
    const snapSection = snapshot.sections.find((row) => row.title === section.title);
    const related = snapSection
      ? criteria.filter((row) => row.sectionKeys.includes(snapSection.sectionKey))
      : criteria.filter((row) => row.where.toLowerCase().includes(section.title.toLowerCase().slice(0, 6)));

    sections.push({
      title: section.title,
      lines: sectionLinesWithAnnotations(section.text, related),
    });
  }

  const headingBlock = [
    paper.studentName,
    paper.instructorName,
    paper.course,
    paper.due,
  ]
    .map((row) => (typeof row === "string" ? row.replace(/\s+/g, " ").trim() : ""))
    .filter(Boolean);

  const feedbackParagraphs = [
    snapshot.reasoning.replace(/\s+/g, " ").trim(),
    ...snapshot.sections.map((row) => `${row.title} (${row.scorePercent}%): ${row.note.replace(/\s+/g, " ").trim()}`),
  ].filter(Boolean);

  return {
    paperTitle: paper.displayTitle ?? paper.title,
    headingBlock,
    ink,
    letterGrade: snapshot.letterGrade ?? null,
    totalPercent: snapshot.totalPercent,
    rubricPointTotal: { earned, max: max || 100 },
    estimatedLine: HAND_GRADED_ESTIMATED_NOT_OFFICIAL,
    blueNote: ink.blueNote,
    sections,
    rubricTitle: HAND_GRADED_RUBRIC_SUMMARY_TITLE,
    rubricRows,
    feedbackTitle: HAND_GRADED_FEEDBACK_SUMMARY_TITLE,
    feedbackParagraphs,
  };
}