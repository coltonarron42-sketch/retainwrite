// SOP: coaching only, never generate submission text

import { readFileSync } from "node:fs";
import { join } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PageSizes, StandardFonts, rgb, type PDFPage, type PDFFont } from "pdf-lib";
import { HAND_GRADED_ESTIMATED_NOT_OFFICIAL } from "@/lib/pau-grade/hand-graded-copy";
import type { HandGradedMark, HandGradedModel } from "@/lib/pau-grade/hand-graded-model";
import { pdfInkRgb, type PauGradeInkChoice } from "@/lib/pau-grade/hand-graded-ink";

const PAGE_W = PageSizes.Letter[0]!;
const PAGE_H = PageSizes.Letter[1]!;
const MARGIN_LEFT = 72;
const MARGIN_RIGHT = 72;
const MARGIN_BOTTOM = 72;
const MARGIN_TOP = 72;
const GUTTER_X = 418;
const BODY_MAX_W = GUTTER_X - MARGIN_LEFT - 12;
const LINE_GAP = 16;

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

function drawBody(
  page: PDFPage,
  text: string,
  x: number,
  y: number,
  font: PDFFont,
  size: number,
  maxWidth: number,
): number {
  let cursorY = y;
  for (const line of wrapText(text, font, size, maxWidth)) {
    page.drawText(line, { x, y: cursorY, size, font, color: rgb(0.1, 0.1, 0.1) });
    cursorY -= LINE_GAP;
  }
  return cursorY;
}

function drawInk(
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
    cursorY -= LINE_GAP + 2;
  }
  return cursorY;
}

function drawMark(page: PDFPage, mark: HandGradedMark, color: ReturnType<typeof rgb>, nanum: PDFFont) {
  switch (mark.kind) {
    case "circle":
      page.drawEllipse({
        x: mark.cx,
        y: mark.cy,
        xScale: mark.r,
        yScale: mark.r,
        borderColor: color,
        borderWidth: 2,
      });
      break;
    case "underline":
      page.drawLine({
        start: { x: mark.x, y: mark.y },
        end: { x: mark.x + mark.width, y: mark.y },
        thickness: 1.5,
        color,
      });
      break;
    case "arrow":
      page.drawLine({
        start: { x: mark.x1, y: mark.y1 },
        end: { x: mark.x2, y: mark.y2 },
        thickness: 1.5,
        color,
      });
      page.drawLine({
        start: { x: mark.x2, y: mark.y2 },
        end: { x: mark.x2 - 5, y: mark.y2 + 4 },
        thickness: 1.5,
        color,
      });
      page.drawLine({
        start: { x: mark.x2, y: mark.y2 },
        end: { x: mark.x2 - 5, y: mark.y2 - 4 },
        thickness: 1.5,
        color,
      });
      break;
    case "check":
      page.drawLine({
        start: { x: mark.x, y: mark.y },
        end: { x: mark.x + 5, y: mark.y - 6 },
        thickness: 1.8,
        color,
      });
      page.drawLine({
        start: { x: mark.x + 5, y: mark.y - 6 },
        end: { x: mark.x + 14, y: mark.y + 6 },
        thickness: 1.8,
        color,
      });
      break;
    case "star":
      page.drawText("★", { x: mark.x, y: mark.y, size: 14, font: nanum, color });
      break;
    case "smiley":
      page.drawText("☺", { x: mark.x, y: mark.y, size: 14, font: nanum, color });
      break;
    default:
      break;
  }
}

function drawCoverPage(
  page: PDFPage,
  model: HandGradedModel,
  times: PDFFont,
  timesBold: PDFFont,
  nanum: PDFFont,
  color: ReturnType<typeof rgb>,
) {
  const title = model.paperTitle;
  const titleW = timesBold.widthOfTextAtSize(title, 16);
  page.drawText(title, {
    x: (PAGE_W - titleW) / 2,
    y: PAGE_H - MARGIN_TOP - 8,
    size: 16,
    font: timesBold,
    color: rgb(0.12, 0.12, 0.12),
  });

  let noteY = PAGE_H - MARGIN_TOP - 36;
  noteY = drawInk(page, HAND_GRADED_ESTIMATED_NOT_OFFICIAL, MARGIN_LEFT, noteY, nanum, 13, color, PAGE_W - MARGIN_LEFT - MARGIN_RIGHT);
  if (model.blueNote) {
    noteY = drawInk(page, model.blueNote, MARGIN_LEFT, noteY - 4, nanum, 12, color, PAGE_W - MARGIN_LEFT - MARGIN_RIGHT);
  }

  const circleX = PAGE_W / 2;
  const circleY = PAGE_H / 2 + 40;
  const radius = 52;
  page.drawEllipse({
    x: circleX,
    y: circleY,
    xScale: radius,
    yScale: radius,
    borderColor: color,
    borderWidth: 2.5,
  });

  const letter = model.letterGrade?.trim() ?? "";
  if (letter) {
    const letterSize = 48;
    const letterW = nanum.widthOfTextAtSize(letter, letterSize);
    page.drawText(letter, {
      x: circleX - letterW / 2,
      y: circleY - letterSize / 3,
      size: letterSize,
      font: nanum,
      color,
    });
    const scoreLine = `${model.totalPercent}%`;
    const scoreSize = 20;
    const scoreW = nanum.widthOfTextAtSize(scoreLine, scoreSize);
    page.drawText(scoreLine, {
      x: circleX - scoreW / 2,
      y: circleY - radius - 28,
      size: scoreSize,
      font: nanum,
      color,
    });
  } else {
    const scoreLine = `${model.totalPercent}%`;
    const scoreSize = 40;
    const scoreW = nanum.widthOfTextAtSize(scoreLine, scoreSize);
    page.drawText(scoreLine, {
      x: circleX - scoreW / 2,
      y: circleY - scoreSize / 3,
      size: scoreSize,
      font: nanum,
      color,
    });
  }

  page.drawText("estimated grade, not official", {
    x: MARGIN_LEFT,
    y: MARGIN_BOTTOM,
    size: 11,
    font: nanum,
    color,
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

  const cover = pdfDoc.addPage(PageSizes.Letter);
  drawCoverPage(cover, model, times, timesBold, nanum, color);

  for (const section of model.bodyPages) {
    let page = pdfDoc.addPage(PageSizes.Letter);
    let y = PAGE_H - MARGIN_TOP;
    y = drawBody(page, section.sectionTitle, MARGIN_LEFT, y, timesBold, 13, BODY_MAX_W) - 8;

    const firstLineY = y;
    for (const line of section.lines) {
      if (y < MARGIN_BOTTOM + 40) {
        page = pdfDoc.addPage(PageSizes.Letter);
        y = PAGE_H - MARGIN_TOP;
      }
      const lineY = y;
      page.drawText(line, { x: MARGIN_LEFT, y: lineY, size: 12, font: times, color: rgb(0.08, 0.08, 0.08) });
      y -= LINE_GAP;
      for (const hit of section.highlights) {
        if (Math.abs(hit.y - (720 - (firstLineY - lineY))) < 20 || section.highlights.length === 1) {
          page.drawRectangle({
            x: MARGIN_LEFT,
            y: lineY - 3,
            width: Math.min(times.widthOfTextAtSize(line, 12) + 4, BODY_MAX_W),
            height: 14,
            color: rgb(1, 0.95, 0.2),
            opacity: 0.45,
          });
        }
      }
    }

    let gutterY = PAGE_H - MARGIN_TOP - 20;
    for (const note of section.gutterNotes) {
      if (gutterY < MARGIN_BOTTOM) break;
      gutterY = drawInk(page, note.text, GUTTER_X, gutterY, nanum, 11, color, PAGE_W - GUTTER_X - MARGIN_RIGHT) - 10;
    }

    for (const mark of section.marks) {
      drawMark(page, mark, color, nanum);
    }
  }

  let rubricPage = pdfDoc.addPage(PageSizes.Letter);
  let ry = PAGE_H - MARGIN_TOP;
  ry = drawInk(rubricPage, model.rubricTitle, MARGIN_LEFT, ry, nanum, 20, color, PAGE_W - MARGIN_LEFT - MARGIN_RIGHT) - 12;
  for (const row of model.rubricRows) {
    if (ry < MARGIN_BOTTOM + 60) {
      rubricPage = pdfDoc.addPage(PageSizes.Letter);
      ry = PAGE_H - MARGIN_TOP;
    }
    const head = `${row.name} (${row.weight}%, score ${row.scorePercent}%)`;
    ry = drawBody(rubricPage, head, MARGIN_LEFT, ry, timesBold, 12, PAGE_W - MARGIN_LEFT - MARGIN_RIGHT) - 4;
    ry =
      drawInk(
        rubricPage,
        `Works: ${row.works}`,
        MARGIN_LEFT + 8,
        ry,
        nanum,
        11,
        color,
        PAGE_W - MARGIN_LEFT - MARGIN_RIGHT - 8,
      ) - 2;
    if (row.missing.trim()) {
      ry = drawInk(
        rubricPage,
        `Missing: ${row.missing}`,
        MARGIN_LEFT + 8,
        ry,
        nanum,
        11,
        color,
        PAGE_W - MARGIN_LEFT - MARGIN_RIGHT - 8,
      ) - 8;
    }
  }

  let feedbackPage = pdfDoc.addPage(PageSizes.Letter);
  let fy = PAGE_H - MARGIN_TOP;
  fy = drawInk(feedbackPage, model.feedbackTitle, MARGIN_LEFT, fy, nanum, 20, color, PAGE_W - MARGIN_LEFT - MARGIN_RIGHT) - 12;
  for (const para of model.feedbackParagraphs) {
    if (fy < MARGIN_BOTTOM + 40) {
      feedbackPage = pdfDoc.addPage(PageSizes.Letter);
      fy = PAGE_H - MARGIN_TOP;
    }
    fy = drawBody(feedbackPage, para, MARGIN_LEFT, fy, times, 12, PAGE_W - MARGIN_LEFT - MARGIN_RIGHT) - 10;
  }

  feedbackPage.drawText("Nanum Pen Script © NAVER · SIL Open Font License 1.1", {
    x: MARGIN_LEFT,
    y: MARGIN_BOTTOM - 8,
    size: 8,
    font: times,
    color: rgb(0.35, 0.35, 0.35),
  });

  return new Uint8Array(await pdfDoc.save());
}