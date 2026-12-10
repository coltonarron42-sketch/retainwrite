// SOP: coaching only, never generate submission text

import { readFileSync } from "node:fs";
import { join } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PageSizes, StandardFonts, rgb, type PDFPage, type PDFFont, type RGB } from "pdf-lib";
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

function inkColor(choice: PauGradeInkChoice): RGB {
  const [r, g, b] = pdfInkRgb(choice.color);
  return rgb(r, g, b);
}

type Pt = { x: number; y: number };

function drawPolyline(page: PDFPage, points: Pt[], color: RGB, thickness = 1.15) {
  for (let i = 1; i < points.length; i += 1) {
    page.drawLine({
      start: points[i - 1]!,
      end: points[i]!,
      thickness,
      color,
    });
  }
}

function drawStarMark(page: PDFPage, cx: number, cy: number, outer: number, color: RGB) {
  const inner = outer * 0.42;
  const pts: Pt[] = [];
  for (let i = 0; i < 10; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? outer : inner;
    pts.push({ x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius });
  }
  pts.push(pts[0]!);
  drawPolyline(page, pts, color, 1.2);
}

function drawSmileyMark(page: PDFPage, cx: number, cy: number, radius: number, color: RGB) {
  page.drawEllipse({
    x: cx,
    y: cy,
    xScale: radius,
    yScale: radius,
    borderColor: color,
    borderWidth: 1.15,
  });
  for (const side of [-1, 1]) {
    page.drawEllipse({
      x: cx + side * radius * 0.34,
      y: cy + radius * 0.22,
      xScale: 0.85,
      yScale: 0.85,
      color,
    });
  }
  const smile: Pt[] = [];
  const smileR = radius * 0.48;
  for (let i = 0; i <= 8; i += 1) {
    const angle = Math.PI * 0.15 + (Math.PI * 0.7 * i) / 8;
    smile.push({
      x: cx + Math.cos(angle) * smileR,
      y: cy - radius * 0.08 - Math.sin(angle) * smileR,
    });
  }
  drawPolyline(page, smile, color, 1.1);
}

function drawCheckMark(page: PDFPage, x: number, y: number, color: RGB) {
  page.drawLine({
    start: { x, y: y + 2 },
    end: { x: x + 5, y: y - 4 },
    thickness: 1.5,
    color,
  });
  page.drawLine({
    start: { x: x + 5, y: y - 4 },
    end: { x: x + 12, y: y + 7 },
    thickness: 1.5,
    color,
  });
}

function drawArrowHead(page: PDFPage, tip: Pt, toward: Pt, color: RGB) {
  const angle = Math.atan2(tip.y - toward.y, tip.x - toward.x);
  const length = 7;
  const spread = 0.48;
  for (const side of [-spread, spread]) {
    page.drawLine({
      start: tip,
      end: {
        x: tip.x - length * Math.cos(angle + side),
        y: tip.y - length * Math.sin(angle + side),
      },
      thickness: 1.25,
      color,
    });
  }
}

function drawCurvedArrow(page: PDFPage, from: Pt, to: Pt, color: RGB) {
  const control = {
    x: from.x + (to.x - from.x) * 0.35,
    y: Math.max(from.y, to.y) + 36,
  };
  const steps = 14;
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const u = 1 - t;
    pts.push({
      x: u * u * from.x + 2 * u * t * control.x + t * t * to.x,
      y: u * u * from.y + 2 * u * t * control.y + t * t * to.y,
    });
  }
  drawPolyline(page, pts, color, 1.2);
  const prev = pts[pts.length - 2] ?? from;
  drawArrowHead(page, to, prev, color);
}

function drawWobblyEllipse(page: PDFPage, cx: number, cy: number, rx: number, ry: number, color: RGB, phase: number) {
  const steps = 26;
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = (i / steps) * Math.PI * 2;
    const wobble = 1 + 0.07 * Math.sin(3 * t + phase) + 0.04 * Math.cos(5 * t + phase);
    pts.push({
      x: cx + Math.cos(t) * rx * wobble,
      y: cy + Math.sin(t) * ry * wobble,
    });
  }
  drawPolyline(page, pts, color, 1.15);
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

function drawCircledLabel(
  page: PDFPage,
  cx: number,
  cy: number,
  label: string,
  font: PDFFont,
  size: number,
  color: RGB,
  opts?: { rx?: number; ry?: number },
) {
  const w = font.widthOfTextAtSize(label, size);
  const rx = opts?.rx ?? Math.max(16, w / 2 + 8);
  const ry = opts?.ry ?? Math.max(12, size * 0.85);
  page.drawEllipse({
    x: cx,
    y: cy,
    xScale: rx,
    yScale: ry,
    borderColor: color,
    borderWidth: 1.6,
  });
  page.drawText(label, { x: cx - w / 2, y: cy - size / 3, size, font, color });
}

function drawGradeStamp(page: PDFPage, model: HandGradedModel, nanum: PDFFont, color: RGB) {
  const { earned, max } = model.rubricPointTotal;
  const scoreLabel = `${earned}/${max}`;
  let stampX = PAGE_W - MARGIN_RIGHT - 36;
  const stampY = PAGE_H - MARGIN_TOP - 8;
  drawCircledLabel(page, stampX, stampY, scoreLabel, nanum, 11, color, { rx: 24, ry: 16 });
  if (model.letterGrade) {
    stampX -= 58;
    drawCircledLabel(page, stampX, stampY, model.letterGrade, nanum, 14, color, { rx: 18, ry: 16 });
  }
  const disclaimer = "estimated grade, not official";
  const dSize = 9;
  const dW = nanum.widthOfTextAtSize(disclaimer, dSize);
  page.drawText(disclaimer, {
    x: PAGE_W - MARGIN_RIGHT - dW,
    y: stampY - 28,
    size: dSize,
    font: nanum,
    color,
  });
}

type GutterBand = { high: number; low: number };

type PageGutterLayout = {
  bands: GutterBand[];
  notes: Set<string>;
};

function gutterNoteHeight(text: string, font: PDFFont, size: number, maxWidth: number): number {
  const lines = wrapText(text, font, size, maxWidth);
  return Math.max(LINE_GAP, lines.length * (LINE_GAP + 1)) + 4;
}

function allocateGutterTop(layout: PageGutterLayout, preferredTop: number, height: number): number {
  let top = preferredTop;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const low = top - height;
    const clashes = layout.bands.some((band) => low <= band.high && top >= band.low);
    if (!clashes) {
      layout.bands.push({ high: top, low });
      return top;
    }
    const floor = Math.min(...layout.bands.map((band) => band.low));
    top = floor - 8;
  }
  const low = top - height;
  layout.bands.push({ high: top, low });
  return top;
}

function drawInkWrapped(
  page: PDFPage,
  text: string,
  x: number,
  y: number,
  font: PDFFont,
  size: number,
  color: RGB,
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
  color: RGB,
  gutterLayout: PageGutterLayout,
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

  if (line.showCheck) drawCheckMark(page, MARGIN_LEFT - 16, y, color);
  if (line.showStar) drawStarMark(page, MARGIN_LEFT - 32, y + 4, 6.5, color);
  if (line.showSmiley) drawSmileyMark(page, MARGIN_LEFT - 48, y + 4, 6.5, color);

  let arrowFrom: Pt = {
    x: MARGIN_LEFT + Math.min(textW, BODY_MAX_W - 8),
    y: y + 4,
  };
  if (line.circleText) {
    const at = line.text.indexOf(line.circleText);
    if (at >= 0) {
      const before = line.text.slice(0, at);
      const x0 = MARGIN_LEFT + times.widthOfTextAtSize(before, bodySize);
      const spanW = times.widthOfTextAtSize(line.circleText, bodySize);
      const cx = x0 + spanW / 2;
      const cy = y + 4;
      const rx = spanW / 2 + 5;
      drawWobblyEllipse(page, cx, cy, rx, 9, color, cx);
      arrowFrom = { x: Math.min(cx + rx + 2, GUTTER_X - 24), y: cy };
    }
  }

  if (line.gutterNote) {
    const note = line.gutterNote.trim();
    if (note && !gutterLayout.notes.has(note)) {
      gutterLayout.notes.add(note);
      const noteWidth = PAGE_W - GUTTER_X - MARGIN_RIGHT;
      const noteHeight = gutterNoteHeight(note, nanum, 10, noteWidth);
      const noteTop = allocateGutterTop(gutterLayout, y + 4, noteHeight);
      drawInkWrapped(page, note, GUTTER_X, noteTop, nanum, 10, color, noteWidth);
      drawCurvedArrow(page, arrowFrom, { x: GUTTER_X - 3, y: noteTop }, color);
    }
  }

  return y - LINE_GAP - (line.paragraphGapAfter ? PARA_GAP : 0);
}

function drawRubricPage(page: PDFPage, model: HandGradedModel, nanum: PDFFont, color: RGB) {
  drawGradeStamp(page, model, nanum, color);
  let y = PAGE_H - MARGIN_TOP - 4;
  page.drawText("Professor Pau's Grade", {
    x: MARGIN_LEFT,
    y,
    size: 18,
    font: nanum,
    color,
  });
  y -= 20;
  page.drawText(HAND_GRADED_RUBRIC_SUMMARY_TITLE, {
    x: MARGIN_LEFT,
    y,
    size: 14,
    font: nanum,
    color,
  });
  y = PAGE_H - MARGIN_TOP - 58;
  if (model.overallComment) {
    y = drawInkWrapped(page, model.overallComment, MARGIN_LEFT, y, nanum, 12, color, PAGE_W - MARGIN_LEFT - MARGIN_RIGHT) - 8;
  }

  const noteWidth = PAGE_W - MARGIN_LEFT - MARGIN_RIGHT - 70;
  for (const row of model.rubricRows) {
    const points = `${row.pointsEarned}/${row.pointsMax}`;
    page.drawText(row.name, { x: MARGIN_LEFT, y, size: 14, font: nanum, color });
    drawCircledLabel(page, PAGE_W - MARGIN_RIGHT - 28, y + 4, points, nanum, 11, color, { rx: 20, ry: 13 });
    y -= 18;
    if (row.works.trim()) {
      y = drawInkWrapped(page, row.works, MARGIN_LEFT + 14, y, nanum, 11, color, noteWidth) - 2;
    }
    if (row.missing.trim()) {
      y = drawInkWrapped(page, row.missing, MARGIN_LEFT + 14, y, nanum, 11, color, noteWidth) - 10;
    }
  }

  const { earned, max } = model.rubricPointTotal;
  const totalLine = model.letterGrade
    ? `Total ${earned}/${max} = ${model.totalPercent}% = ${model.letterGrade}`
    : `Total ${earned}/${max} = ${model.totalPercent}%`;
  const totalSize = 12;
  const totalW = nanum.widthOfTextAtSize(totalLine, totalSize);
  const rx = totalW / 2 + 14;
  const ry = 16;
  const cx = MARGIN_LEFT + 8 + rx;
  const cy = y - ry - 6;
  drawCircledLabel(page, cx, cy, totalLine, nanum, totalSize, color, { rx, ry });
}

function drawFeedbackPage(page: PDFPage, model: HandGradedModel, times: PDFFont, nanum: PDFFont, color: RGB) {
  let y = PAGE_H - MARGIN_TOP;
  page.drawText(HAND_GRADED_FEEDBACK_SUMMARY_TITLE, {
    x: MARGIN_LEFT,
    y,
    size: 20,
    font: nanum,
    color,
  });
  y -= 22;
  page.drawText("Every score and note below is from this grade.", {
    x: MARGIN_LEFT,
    y,
    size: 12,
    font: nanum,
    color,
  });
  y -= 22;
  if (model.overallComment) {
    y = drawInkWrapped(page, model.overallComment, MARGIN_LEFT, y, nanum, 12, color, PAGE_W - MARGIN_LEFT - MARGIN_RIGHT) - 8;
  }

  const noteWidth = PAGE_W - MARGIN_LEFT - MARGIN_RIGHT - 16;
  for (const item of model.feedbackItems) {
    if (y < MARGIN_BOTTOM + 70) break;
    if (item.mark === "check") drawCheckMark(page, MARGIN_LEFT, y, color);
    else {
      const tip = { x: MARGIN_LEFT + 14, y: y + 3 };
      page.drawLine({ start: { x: MARGIN_LEFT, y: y + 3 }, end: tip, thickness: 1.3, color });
      drawArrowHead(page, tip, { x: MARGIN_LEFT, y: y + 3 }, color);
    }
    page.drawText(item.heading, { x: MARGIN_LEFT + 20, y, size: 15, font: nanum, color });
    drawCircledLabel(
      page,
      PAGE_W - MARGIN_RIGHT - 28,
      y + 4,
      `${item.pointsEarned}/${item.pointsMax}`,
      nanum,
      11,
      color,
      { rx: 20, ry: 13 },
    );
    y -= 18;
    if (item.works) {
      drawCheckMark(page, MARGIN_LEFT + 8, y, color);
      y = drawInkWrapped(page, item.works, MARGIN_LEFT + 26, y, nanum, 12, color, noteWidth) - 2;
    }
    if (item.missing) {
      const tip = { x: MARGIN_LEFT + 22, y: y + 3 };
      page.drawLine({ start: { x: MARGIN_LEFT + 8, y: y + 3 }, end: tip, thickness: 1.2, color });
      drawArrowHead(page, tip, { x: MARGIN_LEFT + 8, y: y + 3 }, color);
      y = drawInkWrapped(page, item.missing, MARGIN_LEFT + 26, y, nanum, 12, color, noteWidth) - 2;
    }
    if (item.why) {
      y = drawInkWrapped(page, item.why, MARGIN_LEFT + 26, y, nanum, 12, color, noteWidth) - 12;
    }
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
  let gutterLayout: PageGutterLayout = { bands: [], notes: new Set() };
  let y = PAGE_H - MARGIN_TOP;
  let firstPaperPage = true;

  if (firstPaperPage) {
    drawGradeStamp(page, model, nanum, color);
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
      gutterLayout = { bands: [], notes: new Set() };
      y = PAGE_H - MARGIN_TOP;
    }
    page.drawText(section.title, { x: MARGIN_LEFT, y, size: 12, font: timesBold, color: rgb(0.1, 0.1, 0.1) });
    y -= LINE_GAP + 6;

    for (const line of section.lines) {
      if (y < MARGIN_BOTTOM + 40) {
        page = pdfDoc.addPage(PageSizes.Letter);
        gutterLayout = { bands: [], notes: new Set() };
        y = PAGE_H - MARGIN_TOP;
      }
      y = drawAnnotatedLine(page, line, y, times, nanum, color, gutterLayout);
    }
    y -= PARA_GAP;
  }

  const rubricPage = pdfDoc.addPage(PageSizes.Letter);
  drawRubricPage(rubricPage, model, nanum, color);

  const feedbackPage = pdfDoc.addPage(PageSizes.Letter);
  drawFeedbackPage(feedbackPage, model, times, nanum, color);

  return new Uint8Array(await pdfDoc.save());
}