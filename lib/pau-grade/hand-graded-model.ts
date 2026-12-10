// SOP: coaching only, never generate submission text

import {
  HAND_GRADED_ESTIMATED_NOT_OFFICIAL,
  HAND_GRADED_FEEDBACK_SUMMARY_TITLE,
  HAND_GRADED_RUBRIC_SUMMARY_TITLE,
} from "@/lib/pau-grade/hand-graded-copy";
import { type PauGradeInkChoice, pauGradeInkChoice } from "@/lib/pau-grade/hand-graded-ink";
import { letterGradeForPercent, type LetterGradeBand } from "@/lib/pau-grade/letter-scale";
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
  /** Substring of `text` to ring with a hand-drawn ellipse. */
  circleText?: string;
  paragraphGapAfter?: boolean;
};

export type HandGradedFeedbackItem = {
  heading: string;
  works: string;
  missing: string;
  why: string;
  mark: "check" | "arrow";
  pointsEarned: number;
  pointsMax: number;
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
  /** Set only when the assignment states a letter scale. Open sections do not clear it. */
  letterGrade: string | null;
  /** Percent implied by the summed rubric points (same numbers as the circled total). */
  totalPercent: number;
  rubricPointTotal: { earned: number; max: number };
  estimatedLine: string;
  blueNote: string | null;
  overallComment: string;
  sections: HandGradedSectionBlock[];
  rubricTitle: string;
  rubricRows: HandGradedRubricRow[];
  feedbackTitle: string;
  feedbackItems: HandGradedFeedbackItem[];
  feedbackParagraphs: string[];
};

/** Unit-weight rubrics (e.g. a single "Assignment fit" row) display as percent out of 100, not 0/1. */
export function exportRubricUsesHundredPointScale(criteria: PauGradeCriterionResult[]): boolean {
  if (!criteria.length) return true;
  if (criteria.length === 1) return true;
  return criteria.every((row) => Math.round(row.weight) === 1);
}

/** Points on one rubric row. Earned is the rounded share of that row's max. */
export function rubricRowPoints(
  scorePercent: number,
  weight: number,
  hundredPointScale = false,
): { earned: number; max: number } {
  if (hundredPointScale) {
    const earned = Math.max(0, Math.min(100, Math.round(scorePercent)));
    return { earned, max: 100 };
  }
  const max = Math.max(0, Math.round(weight));
  let earned = Math.max(0, Math.min(max, Math.round((scorePercent / 100) * max)));
  if (scorePercent > 0 && earned === 0 && max > 0) earned = 1;
  return { earned, max };
}

/** Percent, letter, and the circled total all use this sum. */
export function rubricTotalsFromRows(rows: { pointsEarned: number; pointsMax: number }[]): {
  earned: number;
  max: number;
  percent: number;
} {
  const earned = rows.reduce((sum, row) => sum + row.pointsEarned, 0);
  const max = rows.reduce((sum, row) => sum + row.pointsMax, 0);
  const percent = max > 0 ? Math.round((earned / max) * 100) : 0;
  return { earned, max, percent };
}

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

function rubricRowsWithPoints(
  criteria: PauGradeCriterionResult[],
  hundredPointScale: boolean,
): HandGradedRubricRow[] {
  return criteria.map((row) => {
    const points = rubricRowPoints(row.scorePercent, row.weight, hundredPointScale);
    return { ...row, pointsMax: points.max, pointsEarned: points.earned };
  });
}

function circleSpan(text: string): string | undefined {
  const words = text.split(" ").filter(Boolean);
  if (words.length < 4) return undefined;
  const index = Math.min(2, words.length - 2);
  const span = `${words[index]} ${words[index + 1]}`.replace(/[.,;:!?]+$/g, "").replace(/^[("]+/, "");
  if (span.length < 5 || !text.includes(span)) return undefined;
  return span;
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

  const seenCriteria = new Set<string>();
  const usedNotes = new Set<string>();
  const usedAnchors = new Set<number>();
  const uniqueRelated = related.filter((row) => {
    if (seenCriteria.has(row.name)) return false;
    seenCriteria.add(row.name);
    return true;
  });

  let noteIndex = 0;
  for (const row of uniqueRelated.slice(0, 2)) {
    const note = gutterFromCriterion(row);
    if (!note || usedNotes.has(note)) continue;
    let targetIdx = Math.min(noteIndex * 2, lines.length - 1);
    while (usedAnchors.has(targetIdx) && targetIdx < lines.length - 1) targetIdx += 1;
    if (usedAnchors.has(targetIdx)) continue;
    const target = lines[targetIdx]!;
    usedAnchors.add(targetIdx);
    usedNotes.add(note);
    noteIndex += 1;
    target.gutterNote = note;
    target.circleText = circleSpan(target.text);
    if (row.highlight === "biggest_opportunity") {
      target.highlight = true;
      target.underline = true;
    }
  }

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
  /** Bands parsed from the assignment. Null means no letter, even if a section is still open. */
  letterScale: LetterGradeBand[] | null;
}): HandGradedModel {
  const { snapshot, paper } = input;
  const ink = pauGradeInkChoice(snapshot.openSectionTitles);
  const criteria = snapshot.criteria ?? [];
  const hundredPointScale = exportRubricUsesHundredPointScale(criteria);
  const rubricRows = rubricRowsWithPoints(criteria, hundredPointScale);
  const totals = rubricTotalsFromRows(rubricRows);
  const totalPercent = snapshot.totalPercent;
  const letterGrade = letterGradeForPercent(totalPercent, input.letterScale);
  let earned = totals.earned;
  let max = totals.max;
  if (rubricRows.length) {
    if (hundredPointScale) {
      earned = Math.round(totalPercent);
      max = 100;
    } else if (max > 0) {
      earned = Math.min(max, Math.max(0, Math.round((totalPercent / 100) * max)));
    }
  }
  const sections: HandGradedSectionBlock[] = [];

  for (const section of paper.sections) {
    const snapSection =
      (section.key != null
        ? snapshot.sections.find((row) => row.sectionKey === section.key)
        : null) ?? snapshot.sections.find((row) => row.title === section.title);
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

  const feedbackItems: HandGradedFeedbackItem[] = rubricRows.map((row) => ({
    heading: row.name,
    works: row.works.replace(/\s+/g, " ").trim(),
    missing: row.missing.replace(/\s+/g, " ").trim(),
    why: row.why.replace(/\s+/g, " ").trim(),
    mark: row.highlight === "strength" ? "check" : "arrow",
    pointsEarned: row.pointsEarned,
    pointsMax: row.pointsMax,
  }));

  return {
    paperTitle: paper.displayTitle ?? paper.title,
    headingBlock,
    ink,
    letterGrade,
    totalPercent,
    rubricPointTotal: rubricRows.length
      ? { earned, max: max > 0 ? max : 100 }
      : { earned: Math.round(snapshot.totalPercent), max: 100 },
    estimatedLine: HAND_GRADED_ESTIMATED_NOT_OFFICIAL,
    blueNote: ink.blueNote,
    overallComment: snapshot.reasoning.replace(/\s+/g, " ").trim(),
    sections,
    rubricTitle: HAND_GRADED_RUBRIC_SUMMARY_TITLE,
    rubricRows,
    feedbackTitle: HAND_GRADED_FEEDBACK_SUMMARY_TITLE,
    feedbackItems,
    feedbackParagraphs,
  };
}