// SOP: coaching only, never generate submission text

import {
  drawBodyText,
  drawInkText,
  drawMarks,
  drawYellowHighlight,
  handGradedPdfBytes,
  loadNanumPenFont,
  pageStream,
} from "@/lib/pau-grade/pdf-hand-graded-writer";
import type { HandGradedModel } from "@/lib/pau-grade/hand-graded-model";

export function buildHandGradedPdf(model: HandGradedModel): Uint8Array {
  const nanum = loadNanumPenFont();
  const pages: string[] = [];

  const cover: string[] = [
    ...drawBodyText(model.paperTitle, 72, 740, 14),
    ...drawInkText(model.estimatedLine, 72, 710, 13, nanum.meta),
  ];
  if (model.blueNote) {
    cover.push(...drawInkText(model.blueNote, 72, 685, 12, nanum.meta));
  }
  const gradeLabel = model.letterGrade ?? `${model.totalPercent}%`;
  cover.push(...drawInkText(gradeLabel, 286, 606, 40, nanum.meta));
  cover.push(...drawMarks(model.coverMarks, model.ink));
  pages.push(pageStream(cover));

  for (const section of model.bodyPages) {
    const parts: string[] = [...drawBodyText(section.sectionTitle, 72, 740, 13)];
    let y = 720;
    for (const line of section.lines) {
      if (y < 72) break;
      parts.push(...drawBodyText(line, 72, y, 12));
      y -= 16;
    }
    let noteY = 720;
    for (const note of section.gutterNotes) {
      if (noteY < 72) break;
      const wrapped = note.text.length > 120 ? `${note.text.slice(0, 117)}…` : note.text;
      parts.push(...drawInkText(wrapped, 432, noteY, 11, nanum.meta));
      noteY -= 48;
    }
    for (const hit of section.highlights) {
      parts.push(...drawYellowHighlight(hit.x, hit.y, hit.width, hit.height));
    }
    parts.push(...drawMarks(section.marks, model.ink));
    pages.push(pageStream(parts));
  }

  const rubricParts: string[] = [
    ...drawInkText(model.rubricTitle, 72, 740, 18, nanum.meta),
  ];
  let ry = 710;
  for (const row of model.rubricRows) {
    if (ry < 72) break;
    const line = `${row.name} — weight ${Math.round(row.weight * 100) / 100}: ${row.scorePercent}%`;
    rubricParts.push(...drawBodyText(line, 72, ry, 12));
    ry -= 18;
    const detail = `Works: ${row.works} Missing: ${row.missing}`;
    rubricParts.push(...drawInkText(detail.slice(0, 90), 90, ry, 10, nanum.meta));
    ry -= 24;
  }
  pages.push(pageStream(rubricParts));

  const feedbackParts: string[] = [
    ...drawInkText(model.feedbackTitle, 72, 740, 18, nanum.meta),
  ];
  let fy = 710;
  for (const para of model.feedbackParagraphs) {
    const words = para.replace(/\s+/g, " ").trim();
    let rest = words;
    while (rest.length > 0 && fy >= 72) {
      const chunk = rest.length > 85 ? `${rest.slice(0, 82)}…` : rest;
      feedbackParts.push(...drawBodyText(chunk, 72, fy, 12));
      fy -= 16;
      rest = rest.length > 85 ? rest.slice(82) : "";
    }
    fy -= 8;
  }
  pages.push(pageStream(feedbackParts));

  return handGradedPdfBytes(pages, nanum);
}