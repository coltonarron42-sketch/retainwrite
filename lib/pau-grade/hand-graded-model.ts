// SOP: coaching only, never generate submission text

import {
  HAND_GRADED_ESTIMATED_NOT_OFFICIAL,
  HAND_GRADED_FEEDBACK_SUMMARY_TITLE,
  HAND_GRADED_RUBRIC_SUMMARY_TITLE,
} from "@/lib/pau-grade/hand-graded-copy";
import { type PauGradeInkChoice, pauGradeInkChoice } from "@/lib/pau-grade/hand-graded-ink";
import type { PauGradeCriterionResult, PauGradeSnapshot } from "@/lib/pau-grade/types";
import { studentPaperFromSaved, type StudentPaper } from "@/lib/papers/student-paper";

export type HandGradedGutterNote = {
  text: string;
};

export type HandGradedMark =
  | { kind: "circle"; cx: number; cy: number; r: number }
  | { kind: "underline"; x: number; y: number; width: number }
  | { kind: "arrow"; x1: number; y1: number; x2: number; y2: number }
  | { kind: "check"; x: number; y: number }
  | { kind: "star"; x: number; y: number }
  | { kind: "smiley"; x: number; y: number };

export type HandGradedHighlight = { x: number; y: number; width: number; height: number };

export type HandGradedBodyPage = {
  sectionTitle: string;
  lines: string[];
  gutterNotes: HandGradedGutterNote[];
  highlights: HandGradedHighlight[];
  marks: HandGradedMark[];
};

export type HandGradedModel = {
  paperTitle: string;
  ink: PauGradeInkChoice;
  letterGrade: string | null;
  totalPercent: number;
  estimatedLine: string;
  blueNote: string | null;
  coverMarks: HandGradedMark[];
  bodyPages: HandGradedBodyPage[];
  rubricTitle: string;
  rubricRows: PauGradeCriterionResult[];
  feedbackTitle: string;
  feedbackParagraphs: string[];
};

function firstSentence(text: string): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (!trimmed) return "";
  const match = trimmed.match(/^(.{20,120}?[.!?])(\s|$)/);
  return (match?.[1] ?? trimmed.slice(0, 100)).trim();
}

function wrapWords(text: string, width = 70): string[] {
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
  return lines;
}

function gutterFromCriterion(row: PauGradeCriterionResult): string {
  const parts = [row.works, row.missing, row.why].map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean);
  return parts.join(" ");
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
  const bodyPages: HandGradedBodyPage[] = [];

  let yCursor = 0;
  for (const section of paper.sections) {
    const lines = wrapWords(section.text || "(No saved text in this section at grade time.)");
    const gutterNotes: HandGradedGutterNote[] = [];
    const highlights: HandGradedHighlight[] = [];
    const marks: HandGradedMark[] = [];
    const snapSection = snapshot.sections.find((row) => row.title === section.title);
    const sectionCriteria = snapSection
      ? criteria.filter((row) => row.sectionKeys.includes(snapSection.sectionKey))
      : [];
    const related =
      sectionCriteria.length > 0
        ? sectionCriteria
        : criteria.filter((row) => row.where.toLowerCase().includes(section.title.toLowerCase().slice(0, 6)));

    for (const row of related.slice(0, 2)) {
      gutterNotes.push({ text: gutterFromCriterion(row) });
      if (row.highlight === "strength") {
        marks.push({ kind: "star", x: 92, y: 720 - (yCursor % 600) });
        marks.push({ kind: "smiley", x: 108, y: 720 - (yCursor % 600) });
        marks.push({ kind: "check", x: 76, y: 720 - (yCursor % 600) });
      }
      if (row.highlight === "biggest_opportunity") {
        const quote = firstSentence(row.where || row.missing || row.works);
        if (quote) {
          highlights.push({ x: 72, y: 708 - (yCursor % 600), width: 360, height: 14 });
          marks.push({ kind: "underline", x: 72, y: 706 - (yCursor % 600), width: Math.min(quote.length * 5.5, 360) });
        }
      }
      marks.push({
        kind: "arrow",
        x1: 430,
        y1: 715 - (yCursor % 600),
        x2: 380,
        y2: 708 - (yCursor % 600),
      });
    }

    const sectionResult = snapshot.sections.find((row) => row.title === section.title);
    if (sectionResult?.meetsBar) {
      marks.push({ kind: "check", x: 70, y: 700 - (yCursor % 600) });
    }

    bodyPages.push({ sectionTitle: section.title, lines, gutterNotes, highlights, marks });
    yCursor += lines.length * 16 + 40;
  }

  const coverMarks: HandGradedMark[] = [
    {
      kind: "circle",
      cx: 306,
      cy: 620,
      r: snapshot.letterGrade ? 46 : 38,
    },
  ];

  const feedbackParagraphs = [
    snapshot.reasoning.replace(/\s+/g, " ").trim(),
    ...snapshot.sections.map((row) => `${row.title} (${row.scorePercent}%): ${row.note.replace(/\s+/g, " ").trim()}`),
  ].filter(Boolean);

  return {
    paperTitle: paper.displayTitle ?? paper.title,
    ink,
    letterGrade: snapshot.letterGrade ?? null,
    totalPercent: snapshot.totalPercent,
    estimatedLine: HAND_GRADED_ESTIMATED_NOT_OFFICIAL,
    blueNote: ink.blueNote,
    coverMarks,
    bodyPages,
    rubricTitle: HAND_GRADED_RUBRIC_SUMMARY_TITLE,
    rubricRows: criteria,
    feedbackTitle: HAND_GRADED_FEEDBACK_SUMMARY_TITLE,
    feedbackParagraphs,
  };
}