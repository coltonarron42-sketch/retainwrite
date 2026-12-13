// SOP: coaching only, never generate submission text.
// Word and PDF are built only from sentences the student saved.

import { strToU8, zipSync } from "fflate";
import { confirmedNotes } from "@/lib/coaching/locked-notes";
import { lastNameToken } from "@/lib/flow-checks/reading-details";
import { pdfCenteredWrapLines, pdfCenteredX } from "@/lib/papers/pdf-times-metrics";
import { needsTitlePage } from "@/lib/skeleton/sections";

export type StudentSection = { title: string; text: string; key?: string };

export interface DraftSectionRow {
  key: string;
  title: string;
  kind: string;
  ideas?: string[] | null;
  lockedNotes?: null | string[];
  status?: string | null;
}

export const FLOW_CHECKS_TARGET = "flow_checks";

/** Saved prose for a section key from the autosave map. */
export function savedDraftProse(
  draftMap: Record<string, string | null | undefined>,
  key: string,
): string {
  return Object.hasOwn(draftMap, key) ? savedSectionText(draftMap[key]) : "";
}

/** Idea lines carried into drafting for a section row. */
export function sectionIdeaLines(row: DraftSectionRow): string[] {
  const locked = (row.lockedNotes ?? []).map((entry) => entry.trim()).filter(Boolean);
  return locked.length > 0 ? locked : confirmedNotes(row.ideas);
}

/** Plain text for clipboard export: section bodies then references. */
export function studentPlainTextExport(paper: StudentPaper): string {
  const lines: string[] = [];
  for (const section of paper.sections) {
    const heading = section.title?.trim();
    if (heading && !paper.omitSectionHeadings) lines.push(heading);
    const body = section.text?.trim();
    if (body) lines.push(body);
    if (body || (heading && !paper.omitSectionHeadings)) lines.push("");
  }
  while (lines.length && lines.at(-1) === "") lines.pop();
  if (paper.referenceLines?.length) {
    lines.push("");
    if (paper.referenceTitle?.trim()) lines.push(paper.referenceTitle.trim());
    for (const line of paper.referenceLines) lines.push(line);
  }
  return lines.join("\n").trim();
}

export type StudentPaper = {
  title: string;
  /** Title page line when assignment names a paper number, e.g. Paper #2: … */
  displayTitle?: string;
  /** Stored name only. Empty when the account has no display name. */
  studentName: string | null;
  instructorName?: string | null;
  course: string | null;
  due: string | null;
  citationStyle: string | null;
  titlePage: boolean;
  runningHead?: string | null;
  /** From assignment formattingRules when present (e.g. double-spaced). */
  doubleSpaced?: boolean;
  /** Times New Roman in Word when assignment rules request it. */
  timesNewRoman?: boolean;
  fontSizePt?: number;
  pageNumbers?: boolean;
  mlaHeading?: boolean;
  bodyFirstLineIndent?: boolean;
  omitSectionHeadings?: boolean;
  referenceTitle?: string;
  referenceLines?: string[];
  referencePageBreak?: boolean;
  sections: StudentSection[];
};

function titlePageDisplayTitle(title: string, assignmentText?: string | null): string {
  const blob = assignmentText ?? "";
  const num = blob.match(/position\s+paper\s+#(\d+)/i) ?? blob.match(/paper\s+#(\d+)/i);
  if (!num) return title;
  return `Paper #${num[1]}: ${title}`;
}

function runningHeadFromAssignment(assignmentText: string | null | undefined, title: string): string | null {
  if (!/running\s+head/i.test(assignmentText ?? "")) return null;
  const words = title.split(/\s+/).filter(Boolean);
  return words.slice(0, 6).join(" ").toUpperCase();
}

export function formattingOptionsFromRules(
  rules: string[] | null | undefined,
  citationStyle?: string | null,
): {
  doubleSpaced: boolean;
  timesNewRoman: boolean;
  fontSizePt: number;
} {
  const blob = (rules ?? []).join(" ").toLowerCase();
  const style = (citationStyle ?? "").toUpperCase();
  const styleLayout = style.includes("APA") || style.includes("MLA");
  return {
    doubleSpaced: /double[\s-]?spaced|double[\s-]?spacing/.test(blob) || styleLayout,
    timesNewRoman: /\btimes\s+new\s+roman\b/.test(blob) || /\btimes\s+roman\b/.test(blob) || styleLayout,
    fontSizePt: /\b12\s*pt\b|\b12[\s-]?point\b/.test(blob) || styleLayout ? 12 : 11,
  };
}

export type SavedDraftSection = {
  key: string;
  title: string;
  ideas?: string[] | null;
  /** When set, only a confirmed section may fall back to its locked sentence. */
  status?: string | null;
};

/**
 * The text of one section. A saved edit wins, including a cleared box.
 * Before any save, the locked sentence is the section.
 */
export function sectionDisplayText(
  drafts: Record<string, string | null | undefined>,
  sectionKey: string,
  notes: string[] | null | undefined,
): string {
  const saved = drafts[sectionKey];
  if (typeof saved === "string") return savedSectionText(saved);
  return savedSectionText(confirmedNotes(notes).join("\n"));
}

/** The student saved this section as blank. A missing row still uses the locked sentence. */
export function sectionSavedBlank(
  drafts: Record<string, string | null | undefined>,
  sectionKey: string,
): boolean {
  return typeof drafts[sectionKey] === "string" && !savedSectionText(drafts[sectionKey]);
}

/** Confirmed sections whose current text is empty. A cleared box counts; a locked sentence does not. */
export function emptyConfirmedTitles(
  sections: { key: string; title?: string | null; status?: string | null; ideas?: string[] | null }[],
  drafts: Record<string, string | null | undefined>,
): string[] {
  const titles: string[] = [];
  for (const section of sections) {
    if (section.status !== "confirmed") continue;
    if (sectionDisplayText(drafts, section.key, section.ideas)) continue;
    const title = (section.title ?? section.key).replace(/\s+/g, " ").trim() || section.key;
    titles.push(title);
  }
  return titles;
}

/**
 * Ready when every confirmed section has text after this edit.
 * One empty section keeps the paper in drafting.
 */
export function resumeScreenAfterEdit(
  sections: { key: string; status?: string | null; ideas?: string[] | null; kind?: string }[],
  drafts: Record<string, string | null | undefined>,
  editing: { key: string; text: string },
): "ready" | "drafting" {
  const next = { ...drafts, [editing.key]: editing.text };
  const locked = sections.filter((section) => section.status === "confirmed");
  if (!locked.length) return "drafting";
  const filled = locked.every((section) => sectionDisplayText(next, section.key, section.ideas).length > 0);
  return filled ? "ready" : "drafting";
}

/** Soft note before an export. Not a gate: the student can still download. */
export function emptySectionNote(titles: string[]): string | null {
  const names = titles.map((title) => title.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (!names.length) return null;
  const named = names.length === 1 ? `${names[0]} is empty` : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} are empty`;
  return `${named}. You can keep writing, or export this version anyway.`;
}

/** Sentences the student saved for one section. Blank lines dropped. Nothing invented. */
export function savedSectionText(raw: string | null | undefined): string {
  return (raw ?? "")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" ");
}

/**
 * The paper they wrote. A drafted paragraph wins. Otherwise the locked sentence
 * for that section is included. A section with neither is omitted. Nothing is invented.
 */
export function studentPaperFromSaved(input: {
  title?: string | null;
  studentName?: string | null;
  course?: string | null;
  due?: string | null;
  citationStyle?: string | null;
  formattingRules?: string[] | null;
  assignmentText?: string | null;
  sections: SavedDraftSection[];
  drafts: Record<string, string | null | undefined>;
  /** Export: never substitute locked idea sentences for missing autosaves. */
  studentSavedOnly?: boolean;
  omitSkeletonHeadings?: boolean;
  referenceTitle?: string;
  referenceLines?: string[];
  instructorName?: string | null;
  /** When set, overrides automatic title-page detection from the assignment. */
  forceTitlePage?: boolean | null;
}): StudentPaper {
  const sections: StudentSection[] = [];
  for (const section of input.sections) {
    const saved = input.drafts[section.key];
    const locked =
      section.status && section.status !== "confirmed"
        ? ""
        : savedSectionText(confirmedNotes(section.ideas).join("\n"));
    const text =
      input.studentSavedOnly && section.status === "confirmed"
        ? typeof saved === "string"
          ? savedSectionText(saved)
          : ""
        : typeof saved === "string"
          ? savedSectionText(saved)
          : locked;
    const confirmed = section.status === "confirmed";
    if (!text && !confirmed) continue;
    const title = section.title.replace(/\s+/g, " ").trim() || section.key;
    sections.push({ title, text, key: section.key });
  }
  const title = (input.title ?? "").replace(/\s+/g, " ").trim() || "Untitled paper";
  const studentName = (input.studentName ?? "").replace(/\s+/g, " ").trim();
  const citationStyle = input.citationStyle?.trim() || null;
  const layout = formattingOptionsFromRules(input.formattingRules, citationStyle);
  const styleUp = (citationStyle ?? "").toUpperCase();
  const apa = styleUp.includes("APA");
  const mla = styleUp.includes("MLA");
  const titlePage =
    input.forceTitlePage != null
      ? input.forceTitlePage
      : needsTitlePage({
          formattingRules: input.formattingRules,
          citationStyle: input.citationStyle,
          text: input.assignmentText,
        });
  return {
    title,
    displayTitle: titlePage ? titlePageDisplayTitle(title, input.assignmentText) : title,
    studentName: studentName || null,
    instructorName: (input.instructorName ?? "").trim() || null,
    course: input.course?.trim() || null,
    due: input.due?.trim() || null,
    citationStyle,
    titlePage,
    runningHead: apa ? runningHeadFromAssignment(input.assignmentText, title) : null,
    doubleSpaced: layout.doubleSpaced,
    timesNewRoman: layout.timesNewRoman,
    fontSizePt: layout.fontSizePt,
    pageNumbers: apa || mla,
    mlaHeading: mla,
    bodyFirstLineIndent: apa || mla,
    omitSectionHeadings: input.omitSkeletonHeadings ?? false,
    referenceTitle: input.referenceTitle,
    referenceLines: input.referenceLines,
    sections,
  };
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function paragraph(
  text: string,
  paper: StudentPaper,
  opts?: { bold?: boolean; center?: boolean; firstLineIndent?: boolean; hanging?: boolean; pageBreakBefore?: boolean },
): string {
  const pPr: string[] = [];
  if (paper.doubleSpaced) pPr.push('<w:spacing w:line="480" w:lineRule="auto"/>');
  if (opts?.center) pPr.push('<w:jc w:val="center"/>');
  if (opts?.firstLineIndent) pPr.push('<w:ind w:firstLine="720"/>');
  if (opts?.hanging) pPr.push('<w:ind w:left="720" w:hanging="720"/>');
  if (opts?.pageBreakBefore) pPr.push('<w:pageBreakBefore/>');
  const rPrParts: string[] = [];
  if (opts?.bold) rPrParts.push("<w:b/>");
  if (paper.fontSizePt) rPrParts.push(`<w:sz w:val="${paper.fontSizePt * 2}"/>`);
  if (paper.timesNewRoman) {
    rPrParts.push(
      '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>',
    );
  }
  const rPr = rPrParts.length ? `<w:rPr>${rPrParts.join("")}</w:rPr>` : "";
  const run = `<w:r>${rPr}<w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r>`;
  const pOpen = pPr.length ? `<w:p><w:pPr>${pPr.join("")}</w:pPr>` : "<w:p>";
  return `${pOpen}${run}</w:p>`;
}

function bodyParagraphs(text: string, paper: StudentPaper): string[] {
  const chunks = text.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const indent = paper.bodyFirstLineIndent ? { firstLineIndent: true } : undefined;
  if (chunks.length <= 1) return [paragraph(text, paper, indent)];
  return chunks.map((chunk) => paragraph(chunk, paper, indent));
}

/** A .docx whose body is the student's text. No extra prose. */
export function studentDocx(paper: StudentPaper): Uint8Array {
  const blocks: string[] = [];
  const paperTitle = paper.displayTitle ?? paper.title;
  const titleBold = !(paper.mlaHeading && !paper.titlePage);
  if (paper.mlaHeading && !paper.titlePage) {
    if (paper.studentName) blocks.push(paragraph(paper.studentName, paper));
    if (paper.instructorName) blocks.push(paragraph(paper.instructorName, paper));
    if (paper.course) blocks.push(paragraph(paper.course, paper));
    if (paper.due) blocks.push(paragraph(paper.due, paper));
    blocks.push(paragraph("", paper));
    blocks.push(paragraph(paperTitle, paper, { bold: false, center: true }));
    blocks.push(paragraph("", paper));
  } else if (paper.titlePage) {
    blocks.push(paragraph(paperTitle, paper, { bold: titleBold, center: true }));
    if (paper.studentName) blocks.push(paragraph(paper.studentName, paper, { center: true }));
    if (paper.course) blocks.push(paragraph(paper.course, paper, { center: true }));
    if (paper.due) blocks.push(paragraph(paper.due, paper, { center: true }));
    blocks.push(`<w:p><w:r><w:br w:type="page"/></w:r></w:p>`);
  } else {
    blocks.push(paragraph(paperTitle, paper, { bold: titleBold }));
  }
  for (const section of paper.sections) {
    if (!paper.omitSectionHeadings) blocks.push(paragraph(section.title, paper, { bold: true }));
    blocks.push(...bodyParagraphs(section.text, paper));
  }
  if (paper.referenceTitle && paper.referenceLines?.length) {
    if (paper.referencePageBreak) {
      blocks.push(paragraph("", paper, { pageBreakBefore: true }));
    } else {
      blocks.push(paragraph("", paper));
    }
    blocks.push(paragraph(paper.referenceTitle, paper, { bold: true, center: true }));
    for (const line of paper.referenceLines) blocks.push(paragraph(line, paper, { hanging: true }));
  }
  const useHeaderPages = Boolean(paper.pageNumbers);
  const headerRef = useHeaderPages ? '<w:headerReference w:type="default" r:id="rId2"/>' : "";
  const footerRef = "";
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${blocks.join("")}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/>${headerRef}${footerRef}</w:sectPr></w:body></w:document>`;
  const contentOverrides = [
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
  ];
  if (useHeaderPages) {
    contentOverrides.push(
      '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>',
    );
  }
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${contentOverrides.join("")}</Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const wordRelParts: string[] = [];
  if (useHeaderPages) {
    wordRelParts.push(
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>',
    );
  }
  const wordRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wordRelParts.join("")}</Relationships>`;
  const style = (paper.citationStyle ?? "").toUpperCase();
  const apaWithRunningHead = style.includes("APA") && Boolean(paper.runningHead?.trim());
  const studentLast =
    paper.studentName?.trim() ? lastNameToken(paper.studentName) || paper.studentName.trim().split(/\s+/).pop() || "" : "";
  let headerXml: string | null = null;
  if (useHeaderPages) {
    if (apaWithRunningHead) {
      const head = xmlEscape(paper.runningHead!.trim());
      headerXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="9360"/></w:tabs></w:pPr><w:r><w:t xml:space="preserve">${head}</w:t></w:r><w:r><w:tab/></w:r><w:fldSimple w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:hdr>`;
    } else {
      const prefix = studentLast ? `<w:r><w:t xml:space="preserve">${xmlEscape(studentLast)} </w:t></w:r>` : "";
      headerXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:jc w:val="right"/></w:pPr>${prefix}<w:fldSimple w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:hdr>`;
    }
  }
  const footerXml = null;
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(contentTypes),
    "_rels/.rels": strToU8(rels),
    "word/document.xml": strToU8(document),
    "word/_rels/document.xml.rels": strToU8(wordRels),
  };
  if (headerXml) files["word/header1.xml"] = strToU8(headerXml);
  if (footerXml) files["word/footer1.xml"] = strToU8(footerXml);
  return zipSync(files);
}

function pdfEscape(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/** Type1 fonts in this PDF are WinAnsi. Keep the student's words; drop characters the font cannot draw. */
function pdfText(value: string): string {
  let out = "";
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === "“" || ch === "”") out += '"';
    else if (ch === "‘" || ch === "’") out += "'";
    else if (ch === "—" || ch === "–") out += "-";
    else if (code >= 32 && code <= 126) out += ch;
    else if (ch === "\n" || ch === "\t") out += " ";
    else out += "?";
  }
  return out;
}

function wrapLine(text: string, width = 78): string[] {
  const words = pdfText(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > width && current) {
      lines.push(current);
      current = word.slice(0, width);
    } else {
      current = next.slice(0, width);
    }
  }
  if (current) lines.push(current);
  return lines;
}

type PdfPlacement = { text: string; x: number; centered?: boolean };

function pushPdfCenteredLines(text: string, out: PdfPlacement[]) {
  for (const line of pdfCenteredWrapLines(text)) {
    out.push({ text: line, x: PDF_BODY_LEFT, centered: true });
  }
}

const PDF_BODY_LEFT = 72;
const PDF_BODY_FIRST_INDENT = 108;
const PDF_HANG_CONT = 108;
/** Top margin header baseline (page height 792, ~34 pt below physical top). */
const PDF_HEADER_BASELINE = 758;

function pageStream(
  lines: PdfPlacement[],
  lineGap = 16,
  pageNum?: number,
  runningHead?: string | null,
): string {
  const cmds = ["BT", "/F1 12 Tf"];
  const hasHeader = Boolean(runningHead?.trim()) || (pageNum != null && pageNum > 0);
  const headerY = PDF_HEADER_BASELINE;
  let y = hasHeader ? headerY - lineGap * 2 : 740;
  if (runningHead?.trim()) {
    cmds.push(`1 0 0 1 72 ${headerY} Tm (${pdfEscape(runningHead.trim())}) Tj`);
  }
  if (pageNum != null && pageNum > 0) {
    cmds.push(`1 0 0 1 520 ${headerY} Tm (${pdfEscape(String(pageNum))}) Tj`);
  }
  for (const line of lines) {
    if (y < 72) break;
    if (!line.text.trim() && !line.centered) {
      y -= lineGap;
      continue;
    }
    const x = line.centered ? Math.round(pdfCenteredX(line.text) * 1000) / 1000 : line.x;
    cmds.push(`1 0 0 1 ${x} ${y} Tm (${pdfEscape(line.text)}) Tj`);
    y -= lineGap;
  }
  cmds.push("ET");
  return cmds.join("\n");
}

function appendBodyParagraph(text: string, paper: StudentPaper, out: PdfPlacement[]) {
  const chunks = text.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const paras = chunks.length ? chunks : [text.trim()].filter(Boolean);
  for (const para of paras) {
    const wrapped = wrapLine(para, 75);
    wrapped.forEach((line, i) => {
      const indent = paper.bodyFirstLineIndent && i === 0;
      out.push({ text: line, x: indent ? PDF_BODY_FIRST_INDENT : PDF_BODY_LEFT });
    });
    out.push({ text: "", x: PDF_BODY_LEFT });
  }
}

function appendReferenceLine(text: string, out: PdfPlacement[]) {
  const wrapped = wrapLine(text, 75);
  wrapped.forEach((line, i) => {
    out.push({ text: line, x: i === 0 ? PDF_BODY_LEFT : PDF_HANG_CONT });
  });
}

/** A text PDF of the same student paper. */
export function studentPdf(paper: StudentPaper): Uint8Array {
  const placements: PdfPlacement[] = [];
  const pushPlain = (text: string) => {
    for (const line of wrapLine(text)) placements.push({ text: line, x: PDF_BODY_LEFT });
  };
  const paperTitle = paper.displayTitle ?? paper.title;
  if (paper.mlaHeading && !paper.titlePage) {
    if (paper.studentName) pushPlain(paper.studentName);
    if (paper.instructorName) pushPlain(paper.instructorName);
    if (paper.course) pushPlain(paper.course);
    if (paper.due) pushPlain(paper.due);
    placements.push({ text: "", x: PDF_BODY_LEFT });
    pushPdfCenteredLines(paperTitle, placements);
    placements.push({ text: "", x: PDF_BODY_LEFT });
  } else if (paper.titlePage) {
    pushPdfCenteredLines(paperTitle, placements);
    placements.push({ text: "", x: PDF_BODY_LEFT });
    if (paper.studentName) pushPdfCenteredLines(paper.studentName, placements);
    if (paper.course) pushPdfCenteredLines(paper.course, placements);
    if (paper.due) pushPdfCenteredLines(paper.due, placements);
    placements.push({ text: "__pagebreak__", x: PDF_BODY_LEFT });
  } else {
    pushPlain(paperTitle);
    placements.push({ text: "", x: PDF_BODY_LEFT });
  }
  for (const section of paper.sections) {
    if (!paper.omitSectionHeadings && section.title) pushPlain(section.title);
    if (section.text) appendBodyParagraph(section.text, paper, placements);
  }
  if (paper.referenceTitle && paper.referenceLines?.length) {
    if (paper.referencePageBreak) placements.push({ text: "__pagebreak__", x: PDF_BODY_LEFT });
    placements.push({ text: paper.referenceTitle, x: PDF_BODY_LEFT, centered: true });
    for (const line of paper.referenceLines) appendReferenceLine(line, placements);
  }
  const pages: PdfPlacement[][] = [[]];
  for (const line of placements) {
    if (line.text === "__pagebreak__") {
      pages.push([]);
      continue;
    }
    const page = pages[pages.length - 1]!;
    if (page.length >= 40 && line.text.trim()) pages.push([]);
    pages[pages.length - 1]!.push(line);
  }
  const lineGap = paper.doubleSpaced ? 24 : 16;
  const filtered = pages.filter((page) => page.length);
  const apaHead =
    (paper.citationStyle ?? "").toUpperCase().includes("APA") && paper.runningHead?.trim()
      ? paper.runningHead.trim()
      : null;
  const streams = filtered.map((page, i) =>
    pageStream(page, lineGap, paper.pageNumbers ? i + 1 : undefined, apaHead),
  );
  return pdfBytes(
    streams.length
      ? streams
      : [
          pageStream(
            [{ text: pdfText(paper.title), x: PDF_BODY_LEFT }],
            lineGap,
            paper.pageNumbers ? 1 : undefined,
            apaHead,
          ),
        ],
  );
}

function pdfBytes(streams: string[]): Uint8Array {
  const objects = new Map<number, string>();
  objects.set(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>");
  const kids: string[] = [];
  let next = 4;
  for (const stream of streams) {
    const contentId = next++;
    const pageId = next++;
    kids.push(`${pageId} 0 R`);
    objects.set(contentId, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    objects.set(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
    );
  }
  objects.set(1, "<< /Type /Catalog /Pages 2 0 R >>");
  objects.set(2, `<< /Type /Pages /Count ${streams.length} /Kids [${kids.join(" ")}] >>`);
  const ids = [...objects.keys()].sort((a, b) => a - b);
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const id of ids) {
    offsets[id] = body.length;
    body += `${id} 0 obj\n${objects.get(id)}\nendobj\n`;
  }
  const xrefAt = body.length;
  let xref = `xref\n0 ${ids.length + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= ids.length; id += 1) {
    xref += `${String(offsets[id] ?? 0).padStart(10, "0")} 00000 n \n`;
  }
  body += xref;
  body += `trailer\n<< /Size ${ids.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`;
  return strToU8(body);
}

export function exportFilename(title: string, ext: "docx" | "pdf"): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `${slug || "paper"}.${ext}`;
}
