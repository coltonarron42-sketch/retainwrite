// SOP: coaching only, never generate submission text

import { strToU8, unzipSync, zipSync } from "fflate";
import { HAND_GRADED_ESTIMATED_NOT_OFFICIAL } from "@/lib/pau-grade/hand-graded-copy";
import type { HandGradedModel } from "@/lib/pau-grade/hand-graded-model";
import { PAU_GRADE_INK_BLUE, PAU_GRADE_INK_RED } from "@/lib/pau-grade/hand-graded-ink";
import { studentDocx, type StudentPaper } from "@/lib/papers/student-paper";

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function coloredParagraph(text: string, color: string): string {
  return `<w:p><w:r><w:rPr><w:color w:val="${color.replace("#", "")}"/></w:rPr><w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r></w:p>`;
}

export function buildHandGradedDocx(paper: StudentPaper, model: HandGradedModel): Uint8Array {
  const base = studentDocx(paper);
  const inkColor = model.ink.ink === "blue" ? PAU_GRADE_INK_BLUE : PAU_GRADE_INK_RED;
  const appendix: string[] = [
    `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`,
    coloredParagraph(HAND_GRADED_ESTIMATED_NOT_OFFICIAL, inkColor),
    coloredParagraph(`Estimated score: ${model.letterGrade ?? `${model.totalPercent}%`}`, inkColor),
  ];
  if (model.blueNote) appendix.push(coloredParagraph(model.blueNote, PAU_GRADE_INK_BLUE));
  appendix.push(coloredParagraph(model.rubricTitle, inkColor));
  for (const row of model.rubricRows) {
    appendix.push(
      coloredParagraph(`${row.name} (weight ${row.weight}): ${row.scorePercent}%`, inkColor),
    );
    appendix.push(coloredParagraph(`What works: ${row.works}`, inkColor));
    if (row.missing.trim()) appendix.push(coloredParagraph(`What's missing: ${row.missing}`, inkColor));
  }
  appendix.push(coloredParagraph(model.feedbackTitle, inkColor));
  for (const para of model.feedbackParagraphs) {
    appendix.push(coloredParagraph(para, inkColor));
  }

  const files = unzipSync(base) as Record<string, Uint8Array>;
  const docPath = "word/document.xml";
  const xml = new TextDecoder().decode(files[docPath]!);
  const insertAt = xml.lastIndexOf("<w:sectPr>");
  if (insertAt < 0) {
    return base;
  }
  const next = `${xml.slice(0, insertAt)}${appendix.join("")}${xml.slice(insertAt)}`;
  files[docPath] = strToU8(next);
  return zipSync(files);
}