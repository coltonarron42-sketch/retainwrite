// SOP: coaching only, never generate submission text

import { readFileSync } from "node:fs";
import { join } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PageSizes, StandardFonts, rgb, type PDFPage, type PDFFont } from "pdf-lib";
import { HAND_GRADED_FEEDBACK_SUMMARY_TITLE, HAND_GRADED_RUBRIC_SUMMARY_TITLE } from "@/lib/pau-grade/hand-graded-copy";
import type { HandGradedLineAnnotation, HandGradedModel } from "@/lib/pau-grade/hand-graded-model";
import { pdfInkRgb, type PauGradeInkChoice } from "@/lib/pau-grade/hand-graded-ink";

const PAGE_W = PageSizes.Letter[0]!;
const PAGE_H = PageSizes.Letter[1]!;
const MARGIN_LEFT = 72;
const MARGIN_RIGHT = 54;
const MARGIN_BOTTOM = 72;
const MARGIN_TOP = 54;
const GUTTER_X = 418;
const BODY_MAX_W = GUTTER_X - MARGIN_LEFT - 14;
const LINE_GAP = 15;
const PARA_GAP = 10;

function inkColor(choice: PauGradeInkChoice) {
  const [r, g, b] = pdfInkRgb(choice.color);
  return rgb(r, g, b);
}

function nanumFontBytes(): Uint8Array {
  return new Uint8Array(readFileSync(join(process.cwd(), "lib/pau-grade/fonts/NanumPenScript-Regular.ttf")));
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function drawCircleText(
  page: PDFPage,
  cx: number,
  cy: number,
  label: string,
  font: PDFFont,
  size: number,
  radius: number,
  color: ReturnType<typeof rgb>,
) {
  page.drawEllipse({
    x: cx,
    y: cy,
    xScale: radius,
    yScale: radius,
    borderColor: color,
    borderWidth: 2,
  });
  const w = font.widthOfTextAtSize(label, size);
  page.drawText(label, { x: cx - w / 2, y: cy - size / 3, size, font, color });
}

function drawGradeStamp(page: PDFPage, model: HandGradedModel, nanum: PDFFont, times: PDFFont, color: ReturnType<typeof rgb>) {
  const { earned, max } = model.rubricPointTotal;
  const scoreLabel = `${earned}/${max}`;
  let stampX = PAGE_W - MARGIN_RIGHT - 28;
  const stampY = PAGE_H - MARGIN_TOP - 18;
  drawCircleText(page, stampX, stampY, scoreLabel, nanum, 11, 22, color);
  if (model.letterGrade) {
    stampX -= 56;
    drawCircleText(page, stampX, stampY, model.letterGrade, nanum, 13, 20, color);
  }
  const disclaimer = "estimated grade, not official";
  const dSize = 9;
  const dW = nanum.widthOfTextAtSize(disclaimer, dSize);
  page.drawText(disclaimer, {
    x: PAGE_W - MARGIN_RIGHT - dW,
    y: stampY - 34,
    size: dSize,
    font: nanum,
    color,
  });
  void times;
}

function drawInkWrapped(
  page: PDFPage,
  text: string,
  x: number,
  y: number,
  font: PDFFont,
  size: number,
  color: ReturnType<typeof rgb>,
  maxWidth: number,
): number {
  let cursorY = y;
  for (const line of wrapText(text, font, size, maxWidth)) {
    page.drawText(line, { x, y: cursorY, size, font, color });
    cursorY -= LINE_GAP + 1;
  }
  return cursorY;
}

function drawAnnotatedLine(
  page: PDFPage,
  line: HandGradedLineAnnotation,
  y: number,
  times: PDFFont,
  nanum: PDFFont,
  color: ReturnType<typeof rgb>,
): number {
  const bodySize = 12;
  const textW = times.widthOfTextAtSize(line.text, bodySize);

  if (line.highlight) {
    page.drawRectangle({
      x: MARGIN_LEFT,
      y: y - 3,
      width: Math.min(textW + 6, BODY_MAX_W),
      height: 14,
      color: rgb(1, 0.95, 0.2),
      opacity: 0.5,
    });
  }

  page.drawText(line.text, {
    x: MARGIN_LEFT,
    y,
    size: bodySize,
    font: times,
    color: rgb(0.08, 0.08, 0.08),
  });

  if (line.underline) {
    page.drawLine({
      start: { x: MARGIN_LEFT, y: y - 2 },
      end: { x: MARGIN_LEFT + Math.min(textW, BODY_MAX_W), y: y - 2 },
      thickness: 1.4,
      color,
    });
  }

  if (line.showCheck) {
    page.drawLine({
      start: { x: MARGIN_LEFT - 14, y: y + 2 },
      end: { x: MARGIN_LEFT - 9, y: y - 4 },
      thickness: 1.5,
      color,
    });
    page.drawLine({
      start: { x: MARGIN_LEFT - 9, y: y - 4 },
      end: { x: MARGIN_LEFT - 2, y: y + 6 },
      thickness: 1.5,
      color,
    });
  }
  if (line.showStar) {
    page.drawText("★", { x: MARGIN_LEFT - 28, y: y - 1, size: 12, font: nanum, color });
  }
  if (line.showSmiley) {
    page.drawText("☺", { x: MARGIN_LEFT - 42, y: y - 1, size: 12, font: nanum, color });
  }

  if (line.gutterNote) {
    const noteTop = y + 2;
    drawInkWrapped(page, line.gutterNote, GUTTER_X, noteTop, nanum, 10, color, PAGE_W - GUTTER_X - MARGIN_RIGHT);
    const midBody = MARGIN_LEFT + Math.min(textW, BODY_MAX_W) / 2;
    page.drawLine({
      start: { x: GUTTER_X - 8, y: noteTop - 2 },
      end: { x: midBody + 40, y },
      thickness: 1.2,
      color,
    });
    page.drawLine({
      start: { x: midBody + 40, y },
      end: { x: midBody + 34, y: y + 3 },
      thickness: 1.2,
      color,
    });
    page.drawLine({
      start: { x: midBody + 40, y },
      end: { x: midBody + 34, y: y - 3 },
      thickness: 1.2,
      color,
    });
  }

  return y - LINE_GAP - (line.paragraphGapAfter ? PARA_GAP : 0);
}

function drawRubricPage(page: PDFPage, model: HandGradedModel, times: PDFFont, timesBold: PDFFont, nanum: PDFFont, color: ReturnType<typeof rgb>) {
  let y = PAGE_H - MARGIN_TOP;
  page.drawText("Professor Pau's Grade", {
    x: MARGIN_LEFT,
    y,
    size: 18,
    font: nanum,
    color,
  });
  y -= 26;
  page.drawText(HAND_GRADED_RUBRIC_SUMMARY_TITLE, {
    x: MARGIN_LEFT,
    y,
    size: 14,
    font: nanum,
    color,
  });
  y -= 28;

  for (const row of model.rubricRows) {
    const label = row.name;
    const points = `${row.pointsEarned}/${row.pointsMax}`;
    page.drawText(label, { x: MARGIN_LEFT, y, size: 12, font: timesBold, color: rgb(0.1, 0.1, 0.1) });
    const px = PAGE_W - MARGIN_RIGHT - 24;
    drawCircleText(page, px, y + 4, points, nanum, 11, 18, color);
    y -= 22;
    y = drawInkWrapped(page, `Works: ${row.works}`, MARGIN_LEFT + 8, y, nanum, 10, color, PAGE_W - MARGIN_LEFT - MARGIN_RIGHT - 8) - 4;
    if (row.missing.trim()) {
      y = drawInkWrapped(page, `Missing: ${row.missing}`, MARGIN_LEFT + 8, y, nanum, 10, color, PAGE_W - MARGIN_LEFT - MARGIN_RIGHT - 8) - 8;
    }
  }

  const { earned, max } = model.rubricPointTotal;
  const totalLine = model.letterGrade
    ? `${earned}/${max} = ${model.totalPercent}% = ${model.letterGrade}`
    : `${earned}/${max} = ${model.totalPercent}%`;
  drawCircleText(page, PAGE_W / 2, MARGIN_BOTTOM + 36, totalLine, nanum, 12, 48, color);
}

function drawFeedbackPage(page: PDFPage, model: HandGradedModel, times: PDFFont, nanum: PDFFont, color: ReturnType<typeof rgb>) {
  let y = PAGE_H - MARGIN_TOP;
  page.drawText(HAND_GRADED_FEEDBACK_SUMMARY_TITLE, {
    x: MARGIN_LEFT,
    y,
    size: 18,
    font: nanum,
    color,
  });
  y -= 28;
  for (const para of model.feedbackParagraphs) {
  for (const line of wrapText(para, times, 12, PAGE_W - MARGIN_LEFT - MARGIN_RIGHT)) {
      if (y < MARGIN_BOTTOM + 20) break;
      page.drawText(line, { x: MARGIN_LEFT, y, size: 12, font: times, color: rgb(0.1, 0.1, 0.1) });
      y -= LINE_GAP;
    }
    y -= PARA_GAP;
  }
  page.drawText("Nanum Pen Script © NAVER · SIL Open Font License 1.1", {
    x: MARGIN_LEFT,
    y: MARGIN_BOTTOM - 6,
    size: 8,
    font: times,
    color: rgb(0.35, 0.35, 0.35),
  });
}

export async function buildHandGradedPdf(model: HandGradedModel): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  pdfDoc.setTitle(`${model.paperTitle} — Pau's grade`);
  pdfDoc.setProducer("RetainWrite (pdf-lib; Nanum Pen Script OFL)");
  const times = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const timesBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
  const nanum = await pdfDoc.embedFont(nanumFontBytes());
  const color = inkColor(model.ink);

  let page = pdfDoc.addPage(PageSizes.Letter);
  let y = PAGE_H - MARGIN_TOP;
  let firstPaperPage = true;

  if (firstPaperPage) {
    drawGradeStamp(page, model, nanum, times, color);
    for (const row of model.headingBlock) {
      page.drawText(row, { x: MARGIN_LEFT, y, size: 12, font: times, color: rgb(0.1, 0.1, 0.1) });
      y -= LINE_GAP;
    }
    if (model.headingBlock.length) y -= PARA_GAP;
    const titleW = timesBold.widthOfTextAtSize(model.paperTitle, 14);
    page.drawText(model.paperTitle, {
      x: (PAGE_W - titleW) / 2,
      y,
      size: 14,
      font: timesBold,
      color: rgb(0.1, 0.1, 0.1),
    });
    y -= LINE_GAP + PARA_GAP;
    if (model.blueNote) {
      y = drawInkWrapped(page, model.blueNote, MARGIN_LEFT, y, nanum, 11, color, BODY_MAX_W) - 6;
    }
    firstPaperPage = false;
  }

  for (const section of model.sections) {
    if (y < MARGIN_BOTTOM + 80) {
      page = pdfDoc.addPage(PageSizes.Letter);
      y = PAGE_H - MARGIN_TOP;
    }
    page.drawText(section.title, { x: MARGIN_LEFT, y, size: 12, font: timesBold, color: rgb(0.1, 0.1, 0.1) });
    y -= LINE_GAP + 6;

    for (const line of section.lines) {
      if (y < MARGIN_BOTTOM + 40) {
        page = pdfDoc.addPage(PageSizes.Letter);
        y = PAGE_H - MARGIN_TOP;
      }
      y = drawAnnotatedLine(page, line, y, times, nanum, color);
    }
    y -= PARA_GAP;
  }

  const rubricPage = pdfDoc.addPage(PageSizes.Letter);
  drawRubricPage(rubricPage, model, times, timesBold, nanum, color);

  const feedbackPage = pdfDoc.addPage(PageSizes.Letter);
  drawFeedbackPage(feedbackPage, model, times, nanum, color);

  return new Uint8Array(await pdfDoc.save());
}