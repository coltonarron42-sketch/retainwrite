// SOP: coaching only, never generate submission text

import { inTextCitationForReading, planCitationsForSection } from "@/lib/flow-checks/citation-claims";
import { readingAppearsInDraftProse } from "@/lib/flow-checks/reading-backfill";
import {
  bibliographyAuthorDisplay,
  bibliographyExportParts,
} from "@/lib/flow-checks/assignment-bibliography";
import {
  apaReferenceLead,
  authorSortKey,
  mlaWorksCitedAuthor,
  lastNameToken,
  normalizeSavedReading,
  readingAuthorYear,
} from "@/lib/flow-checks/reading-details";
import type { StudentPaper } from "@/lib/papers/student-paper";
import { studentDocx, studentPaperFromSaved, studentPdf } from "@/lib/papers/student-paper";
import { sectionTextHashes } from "@/lib/papers/section-text-hash";
import { sourceDisplayTitle } from "@/lib/intake/source-check-label";
import { normalizeIntakeSourceUrl } from "@/lib/intake/source-text-storage";
import { splitSentences } from "@/lib/text/sentences";

export type SavedReading = {
  title: string;
  url?: string | null;
  notes?: string | null;
  author?: string | null;
  year?: string | null;
  extraUrls?: string[];
  origin?: "manual" | "document_text" | "pdf_annotation" | "extracted_title" | null;
};

export type StudentFormattingChoices = {
  uncertainPicks: CitationOverride[];
  headingDetails?: { studentName?: string; instructorName?: string; due?: string };
};

export type FlowFormattingResult = {
  v: 1;
  at: number;
  sectionHashes: Record<string, string>;
  paper: StudentPaper;
  bibliography: BibliographyEntry[];
  missingDetails: string[];
  insertedCitations: { readingTitle: string; sectionKey: string; sentenceIndex: number }[];
  uncertainCitations?: {
    sectionKey: string;
    sentenceIndex: number;
    sentence: string;
    reason: string;
  }[];
  formatSummary?: string[];
  readingTitles?: string[];
  savedReadings?: SavedReading[];
  studentFormattingChoices?: StudentFormattingChoices;
};

function normDropdownTitleKey(title: string): string {
  return title
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/\.+$/, "")
    .replace(/[^\w\s]/g, "");
}

/** Student-saved sources only. Sheet-extracted bibliography rows drop out once the student has saved their own. */
export function studentSavedReadingsForDropdown(readings: SavedReading[]): SavedReading[] {
  const saved = readings.filter((row) => row.origin === "manual" || row.origin === "pdf_annotation");
  if (saved.length) return saved;
  return readings.filter((row) => row.origin !== "extracted_title" && row.origin !== "document_text");
}

/** Formatting source picker: saved sources only, one row per URL, then per normalized title. */
export function dedupeReadingTitlesForDropdown(
  readings: SavedReading[],
  extraTitles: string[] = [],
): string[] {
  const urlToTitle = new Map<string, string>();
  const normSeen = new Set<string>();
  const ordered: string[] = [];

  const add = (title: string, url?: string | null) => {
    const t = title.replace(/\s+/g, " ").trim();
    if (!t) return;
    const norm = normDropdownTitleKey(t);
    if (url && /^https?:\/\//i.test(url)) {
      const urlKey = normalizeIntakeSourceUrl(url);
      if (urlToTitle.has(urlKey)) return;
      urlToTitle.set(urlKey, t);
      normSeen.add(norm);
      ordered.push(t);
      return;
    }
    if (normSeen.has(norm)) return;
    normSeen.add(norm);
    ordered.push(t);
  };

  for (const row of readings) add(row.title, row.url);
  for (const extra of extraTitles) {
    const match = readings.find((row) => normDropdownTitleKey(row.title) === normDropdownTitleKey(extra));
    add(extra, match?.url);
  }
  return ordered;
}

export function formattingSourceDropdownTitles(
  readings: SavedReading[],
  intakeChecksByUrl?: Record<string, { url: string; cacheTitle: string }>,
): string[] {
  const saved = studentSavedReadingsForDropdown(readings);
  const deduped = dedupeReadingTitlesForDropdown(saved);
  return deduped.map((title) => {
    const row = saved.find((reading) => reading.title.replace(/\s+/g, " ").trim() === title);
    const url = row?.url?.trim();
    const check = url ? intakeChecksByUrl?.[normalizeIntakeSourceUrl(url)] : undefined;
    return sourceDisplayTitle({ title, url, cacheTitle: check?.cacheTitle });
  });
}

export type BibliographyEntry = {
  readingTitle: string;
  line: string;
  needsDetails: boolean;
};

export type LiteralAuthor = { author: string; year: string | null };

const YEAR_IN_TEXT = /\b(19|20)\d{2}\b/;

/** Author and year only when they appear literally in saved title or notes — never invented. */
export function literalAuthorFromSaved(reading: SavedReading): LiteralAuthor | null {
  const title = reading.title.replace(/\s+/g, " ").trim();
  const notes = (reading.notes ?? "").replace(/\s+/g, " ").trim();
  if (reading.author?.trim()) {
    const year =
      reading.year?.trim() ||
      `${title} ${notes}`.match(YEAR_IN_TEXT)?.[0] ||
      null;
    return { author: reading.author.trim(), year };
  }
  const trailingParen = title.match(/\(([^()]+)\)\s*$/);
  if (trailingParen) {
    const inner = trailingParen[1]!.trim();
    const authorYear = inner.match(/^([A-Za-z][A-Za-z\s.'-]{1,40})\s+((19|20)\d{2})$/);
    if (authorYear) {
      return { author: authorYear[1]!.trim(), year: authorYear[2]! };
    }
  }
  const parenTail = title.match(/^(.+?)\s*\((19|20)\d{2}\)\s*$/);
  if (parenTail) {
    const author = parenTail[1]!.replace(/\s+by\s+/i, " ").trim();
    if (
      author.length >= 2 &&
      author.length <= 48 &&
      author.split(/\s+/).length <= 4 &&
      !/^(the|a|an)\b/i.test(author)
    ) {
      return { author, year: parenTail[2]! };
    }
  }
  const byMatch = `${title} ${notes}`.match(/\bby\s+([A-Za-z][A-Za-z\s.'-]{1,60})(?:\s*[,.]|$)/i);
  if (byMatch) {
    const author = byMatch[1]!.trim();
    const year = `${title} ${notes}`.match(YEAR_IN_TEXT)?.[0] ?? null;
    return { author, year };
  }
  const surnameYear = title.match(/^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+((19|20)\d{2})\b/);
  if (surnameYear) {
    return { author: surnameYear[1]!.trim(), year: surnameYear[2]! };
  }
  return null;
}

/** Sentence names the reading via full title or a quoted title substring. */
export function readingNamedInSentence(sentence: string, reading: SavedReading): boolean {
  const title = reading.title.replace(/\s+/g, " ").trim();
  if (!title || title.length < 4) return false;
  const lower = sentence.toLowerCase();
  if (lower.includes(title.toLowerCase())) return true;
  const titleStem = title.replace(/\s*\([^)]+\)\s*$/, "").trim();
  if (titleStem.length >= 4 && lower.includes(titleStem.toLowerCase())) return true;
  const quoted = sentence.match(/["“]([^"”]{4,})["”]/g);
  if (!quoted) return false;
  const titleLower = title.toLowerCase();
  return quoted.some((span) => {
    const inner = span.replace(/^["“]|["”]$/g, "").trim().toLowerCase();
    return inner.length >= 4 && (titleLower.includes(inner) || inner.includes(titleLower));
  });
}

export function sentenceHasParentheticalCitation(sentence: string): boolean {
  return /\([^)]{2,120}\)/.test(sentence);
}

function apaWorkTitleForBibliography(title: string): string {
  return title.replace(/\s+/g, " ").trim().replace(/\.+$/g, "");
}

function apaBibliographyTitleSuffix(title: string): string {
  const work = apaWorkTitleForBibliography(title);
  if (/[?!]$/.test(work)) return work;
  return `${work}.`;
}

export function bibliographyLine(
  reading: SavedReading,
  citationStyle: string | null,
  opts?: { forExport?: boolean; assignmentText?: string | null },
): BibliographyEntry {
  const title = reading.title.replace(/\s+/g, " ").trim();
  const notes = (reading.notes ?? "").replace(/\s+/g, " ").trim();
  const parts = bibliographyExportParts(reading, opts?.assignmentText);
  const workTitle = parts.workTitle || title;
  const meta = readingAuthorYear(reading);
  const year = meta?.year ?? `${title} ${notes}`.match(YEAR_IN_TEXT)?.[0] ?? null;
  const style = (citationStyle ?? "APA").toUpperCase();
  const needsDetails = !meta?.author && !year && !parts.url;
  const placeholder = opts?.forExport ? "" : needsDetails ? " (add author and publication details)" : "";
  const author = meta?.author ? bibliographyAuthorDisplay(meta.author) : null;
  if (style.includes("CHICAGO")) {
    const quoted = `"${workTitle.replace(/[?.]+$/g, "")}."`;
    let line = "";
    if (author && year) line = `${author}. ${quoted} ${year}.`;
    else if (author) line = `${author}. ${quoted}`;
    else if (year) line = `${quoted} ${year}.`;
    else line = `${workTitle.replace(/\?+$/g, "")}.`;
    if (parts.url) line = `${line} ${parts.url}`.trim();
    return { readingTitle: title, line: `${line}${placeholder}`.trim(), needsDetails };
  }
  if (style.includes("MLA")) {
    const quoted = `"${workTitle.replace(/[?.]+$/g, "")}."`;
    let line = "";
    if (author && year) line = `${mlaWorksCitedAuthor(author)}. ${quoted} ${year}.`;
    else if (author) line = `${mlaWorksCitedAuthor(author)}. ${quoted}`;
    else if (year) line = `${quoted} ${year}.`;
    else line = `${workTitle.replace(/\?+$/g, "")}.`;
    if (parts.url) line = `${line} ${parts.url}`.trim();
    line = line.replace(/\.\./g, ".");
    return { readingTitle: title, line: `${line}${placeholder}`.trim(), needsDetails };
  }
  let line = "";
  if (author && year) {
    line = `${apaReferenceLead(author)} (${year}). ${apaBibliographyTitleSuffix(workTitle)}`;
    if (parts.publication) line = `${line} ${parts.publication}`.trim();
  } else if (author) line = `${author}. ${apaBibliographyTitleSuffix(workTitle)}`;
  else if (year) line = `${apaBibliographyTitleSuffix(workTitle)} (${year}).`;
  else line = apaBibliographyTitleSuffix(workTitle);
  if (parts.url) line = `${line} ${parts.url}`.trim();
  line = line.replace(/\.\.(?!\d)/g, ".");
  return { readingTitle: title, line: `${line}${placeholder}`.trim(), needsDetails };
}

export function inTextCitation(reading: SavedReading, citationStyle: string | null): string | null {
  return inTextCitationForReading(reading, citationStyle);
}

function insertCitationBeforeTerminalPunctuation(sentence: string, citation: string): string {
  const trimmed = sentence.trim();
  const m = trimmed.match(/^(.*?)([.!?])?$/);
  const body = (m?.[1] ?? trimmed).trimEnd();
  const punct = m?.[2] ?? ".";
  if (body.includes(citation)) return trimmed;
  return `${body} ${citation}${punct}`;
}

export type CitationOverride = { sectionKey: string; sentenceIndex: number; readingTitle: string };

export function applyReadingsToSections(input: {
  sections: { key: string; title: string; ideas?: string[] | null; status?: string | null }[];
  drafts: Record<string, string | null | undefined>;
  readings: SavedReading[];
  citationStyle: string | null;
  sourceTexts?: Map<string, string>;
  citationOverrides?: CitationOverride[];
}): {
  drafts: Record<string, string>;
  inserted: FlowFormattingResult["insertedCitations"];
  uncertain: NonNullable<FlowFormattingResult["uncertainCitations"]>;
  citedTitles: Set<string>;
} {
  const out: Record<string, string> = {};
  const inserted: FlowFormattingResult["insertedCitations"] = [];
  const uncertain: NonNullable<FlowFormattingResult["uncertainCitations"]> = [];
  const citedTitles = new Set<string>();
  const normalized = input.readings.map((row) => normalizeSavedReading(row));
  const paperText = input.sections
    .map((section) => (input.drafts[section.key] ?? "").trim())
    .filter(Boolean)
    .join(" ");
  for (const section of input.sections) {
    if ((section.status ?? "confirmed") !== "confirmed") continue;
    const base = (input.drafts[section.key] ?? "").trim();
    if (!base) {
      out[section.key] = base;
      continue;
    }
    const sentences = splitSentences(base);
    const plan = planCitationsForSection({
      sectionKey: section.key,
      sentences,
      readings: normalized,
      citationStyle: input.citationStyle,
      sourceTexts: input.sourceTexts,
      paperText,
    });
    const overrides = (input.citationOverrides ?? []).filter((row) => row.sectionKey === section.key);
    for (const override of overrides) {
      const reading = normalized.find((r) => r.title === override.readingTitle);
      const cite = reading ? inTextCitationForReading(reading, input.citationStyle) : null;
      if (!reading || !cite) continue;
      const idx = plan.plans.findIndex((p) => p.sentenceIndex === override.sentenceIndex);
      const row = {
        readingTitle: reading.title,
        sectionKey: section.key,
        sentenceIndex: override.sentenceIndex,
        citation: cite,
      };
      if (idx >= 0) plan.plans[idx] = row;
      else plan.plans.push(row);
      plan.uncertain = plan.uncertain.filter((u) => u.sentenceIndex !== override.sentenceIndex);
      plan.citedTitles.add(reading.title);
    }
    uncertain.push(...plan.uncertain);
    plan.citedTitles.forEach((title) => citedTitles.add(title));
    const next = sentences.map((sentence, sentenceIndex) => {
      const hit = plan.plans.find((row) => row.sentenceIndex === sentenceIndex);
      if (!hit) return sentence;
      inserted.push({
        readingTitle: hit.readingTitle,
        sectionKey: section.key,
        sentenceIndex,
      });
      return insertCitationBeforeTerminalPunctuation(sentence, hit.citation);
    });
    out[section.key] = next.join(" ");
  }
  return { drafts: out, inserted, uncertain, citedTitles };
}

/** Any reading whose in-text form (including student-typed parentheticals) appears in prose. */
export function readingTitlesCitedInDraftText(
  drafts: Record<string, string>,
  readings: SavedReading[],
  citationStyle: string | null,
): string[] {
  const text = Object.values(drafts).join("\n");
  const titles: string[] = [];
  for (const reading of readings) {
    const title = reading.title.replace(/\s+/g, " ").trim();
    const cite = inTextCitationForReading(reading, citationStyle);
    if (cite && text.includes(cite)) {
      titles.push(title);
      continue;
    }
    const meta = readingAuthorYear(reading);
    const year = meta?.year?.match(/\d{4}/)?.[0];
    const last = meta?.author ? lastNameToken(meta.author) : "";
    if (!year || !last) continue;
    const escaped = last.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\([^)]*${escaped}[^)]*${year}[^)]*\\)`, "i").test(text)) {
      titles.push(title);
    }
  }
  return titles;
}

export function buildFlowFormattingResult(input: {
  title?: string | null;
  studentName?: string | null;
  course?: string | null;
  due?: string | null;
  citationStyle?: string | null;
  formattingRules?: string[] | null;
  assignmentText?: string | null;
  sections: { key: string; title: string; ideas?: string[] | null; status?: string | null }[];
  drafts: Record<string, string | null | undefined>;
  readings: SavedReading[];
  /** Assignment saved sources for the dropdown. Citation matching still uses `readings`. */
  savedSources?: SavedReading[];
  intakeChecksByUrl?: Record<string, { url: string; cacheTitle: string }>;
  sourceTexts?: Map<string, string>;
  citationOverrides?: CitationOverride[];
  readingDetailPatches?: { title: string; author?: string; year?: string; url?: string }[];
  instructorName?: string | null;
  headingDetailPatches?: { studentName?: string; instructorName?: string; due?: string };
  applyTitlePage?: boolean;
  applyInTextCitations?: boolean;
  applyBibliography?: boolean;
}): FlowFormattingResult {
  let readings = input.readings
    .map((r) => normalizeSavedReading(r))
    .filter((r) => r.title?.trim());
  for (const patch of input.readingDetailPatches ?? []) {
    const key = patch.title.replace(/\s+/g, " ").trim().toLowerCase();
    let found = false;
    readings = readings.map((r) => {
      if (r.title.replace(/\s+/g, " ").trim().toLowerCase() !== key) return r;
      found = true;
      return normalizeSavedReading({
        ...r,
        author: patch.author ?? r.author,
        year: patch.year ?? r.year,
        url: patch.url ?? r.url,
      });
    });
    if (!found && patch.title.trim()) {
      readings.push(
        normalizeSavedReading({
          title: patch.title.trim(),
          author: patch.author,
          year: patch.year,
          url: patch.url,
        }),
      );
    }
  }
  const applyCitations = input.applyInTextCitations !== false;
  const cited = applyCitations
    ? applyReadingsToSections({
        sections: input.sections,
        drafts: input.drafts,
        readings,
        citationStyle: input.citationStyle ?? null,
        sourceTexts: input.sourceTexts,
        citationOverrides: input.citationOverrides,
      })
    : {
        drafts: Object.fromEntries(
          input.sections.map((section) => [section.key, (input.drafts[section.key] ?? "").trim()]),
        ) as Record<string, string>,
        inserted: [] as FlowFormattingResult["insertedCitations"],
        uncertain: [] as NonNullable<FlowFormattingResult["uncertainCitations"]>,
        citedTitles: new Set<string>(),
      };
  const citedTitleSet = new Set(cited.citedTitles);
  for (const title of readingTitlesCitedInDraftText(cited.drafts, readings, input.citationStyle ?? null)) {
    citedTitleSet.add(title);
  }
  const citedReadings = readings.filter((r) => citedTitleSet.has(r.title));
  const sorted = [...citedReadings].sort((a, b) => authorSortKey(a).localeCompare(authorSortKey(b)));
  const bibOpts = { assignmentText: input.assignmentText ?? null };
  const bibliography = sorted.map((r) => bibliographyLine(r, input.citationStyle ?? null, bibOpts));
  const exportBibliography = sorted.map((r) =>
    bibliographyLine(r, input.citationStyle ?? null, { forExport: true, ...bibOpts }),
  );
  const missingDetails = new Set<string>();
  for (const reading of readings) {
    const title = reading.title.replace(/\s+/g, " ").trim();
    const used =
      citedTitleSet.has(title) ||
      readingAppearsInDraftProse(title, input.drafts) ||
      cited.uncertain.some((row) => row.sentence.toLowerCase().includes(title.slice(0, 12).toLowerCase()));
    if (!used) continue;
    const ry = readingAuthorYear(reading);
    if (!ry?.author || !ry.year) missingDetails.add(title);
    if (citedTitleSet.has(title)) {
      const entry = bibliography.find((row) => row.readingTitle === title);
      if (entry?.needsDetails) missingDetails.add(title);
    }
  }
  const sectionHashes = sectionTextHashes(input.sections, input.drafts);
  const style = (input.citationStyle ?? "").toUpperCase();
  const heading = input.headingDetailPatches;
  const forceTitlePage =
    input.applyTitlePage === undefined ? null : Boolean(input.applyTitlePage);
  let paper = studentPaperFromSaved({
    title: input.title,
    studentName: heading?.studentName?.trim() || input.studentName,
    course: input.course,
    due: heading?.due?.trim() || input.due,
    citationStyle: input.citationStyle,
    formattingRules: input.formattingRules,
    assignmentText: input.assignmentText,
    forceTitlePage,
    sections: input.sections.map((s) => ({
      key: s.key,
      title: s.title,
      ideas: s.ideas,
      status: s.status,
    })),
    drafts: cited.drafts,
    studentSavedOnly: true,
    omitSkeletonHeadings: true,
    instructorName: heading?.instructorName?.trim() || input.instructorName,
  });
  const needsRefs =
    input.applyBibliography !== false &&
    (citedReadings.length > 0 ||
      (input.assignmentText ?? "").toLowerCase().includes("works cited") ||
      (input.assignmentText ?? "").toLowerCase().includes("reference"));
  if (needsRefs && exportBibliography.length) {
    const refsTitle = style.includes("MLA")
      ? "Works Cited"
      : style.includes("CHICAGO")
        ? "Bibliography"
        : "References";
    paper = {
      ...paper,
      referenceLines: exportBibliography.map((row) => row.line),
      referenceTitle: refsTitle,
      referencePageBreak: true,
    };
  }
  const formatSummary = buildHonestFormatSummary(paper, style, cited.inserted.length);
  const readingTitles = formattingSourceDropdownTitles(input.savedSources ?? readings, input.intakeChecksByUrl);
  return {
    v: 1,
    at: Date.now(),
    sectionHashes,
    paper,
    bibliography,
    missingDetails: [...missingDetails],
    insertedCitations: cited.inserted,
    uncertainCitations: cited.uncertain,
    formatSummary,
    readingTitles,
    savedReadings: (input.savedSources ?? readings).map((r) => ({ ...r, title: r.title.replace(/\s+/g, " ").trim() })),
    studentFormattingChoices: {
      uncertainPicks: [...(input.citationOverrides ?? [])],
      headingDetails: input.headingDetailPatches
        ? {
            studentName: input.headingDetailPatches.studentName?.trim() || undefined,
            instructorName: input.headingDetailPatches.instructorName?.trim() || undefined,
            due: input.headingDetailPatches.due?.trim() || undefined,
          }
        : undefined,
    },
  };
}

/** Replay picks and heading details saved on the formatted result. */
export function formattingChoicesReplay(stored: FlowFormattingResult | null | undefined): {
  citationOverrides?: CitationOverride[];
  headingDetailPatches?: { studentName?: string; instructorName?: string; due?: string };
} {
  const choices = stored?.studentFormattingChoices;
  if (!choices) return {};
  const heading = choices.headingDetails;
  const fromPaper = stored?.paper;
  const mergedHeading = {
    studentName: heading?.studentName?.trim() || fromPaper?.studentName?.trim() || undefined,
    instructorName: heading?.instructorName?.trim() || fromPaper?.instructorName?.trim() || undefined,
    due: heading?.due?.trim() || fromPaper?.due?.trim() || undefined,
  };
  const hasHeading =
    mergedHeading.studentName || mergedHeading.instructorName || mergedHeading.due;
  return {
    citationOverrides: choices.uncertainPicks?.length ? choices.uncertainPicks : undefined,
    headingDetailPatches: hasHeading ? mergedHeading : undefined,
  };
}

export function mergeFormattingChoices(
  stored: FlowFormattingResult | null | undefined,
  incoming: {
    uncertainPicks?: CitationOverride[];
    headingDetails?: { studentName?: string; instructorName?: string; due?: string };
  },
): {
  citationOverrides?: CitationOverride[];
  headingDetailPatches?: { studentName?: string; instructorName?: string; due?: string };
} {
  const prior = stored?.studentFormattingChoices;
  const picks = new Map<string, CitationOverride>();
  for (const row of prior?.uncertainPicks ?? []) {
    picks.set(`${row.sectionKey}:${row.sentenceIndex}`, row);
  }
  for (const row of incoming.uncertainPicks ?? []) {
    picks.set(`${row.sectionKey}:${row.sentenceIndex}`, row);
  }
  const heading = {
    ...prior?.headingDetails,
    ...incoming.headingDetails,
  };
  const hasHeading =
    heading.studentName?.trim() || heading.instructorName?.trim() || heading.due?.trim();
  return {
    citationOverrides: picks.size ? [...picks.values()] : undefined,
    headingDetailPatches: hasHeading
      ? {
          studentName: heading.studentName?.trim() || undefined,
          instructorName: heading.instructorName?.trim() || undefined,
          due: heading.due?.trim() || undefined,
        }
      : undefined,
  };
}

function buildHonestFormatSummary(paper: StudentPaper, style: string, insertedCount: number): string[] {
  const lines: string[] = [];
  const apa = style.includes("APA");
  const mla = style.includes("MLA");
  if (apa && paper.titlePage) lines.push("APA title page when the assignment requires one.");
  if (mla) {
    lines.push("Centered paper title without bold.");
    const haveName = Boolean(paper.studentName?.trim());
    const haveInstr = Boolean(paper.instructorName?.trim());
    const haveCourse = Boolean(paper.course?.trim());
    const haveDate = Boolean(paper.due?.trim());
    if (haveName && haveInstr && haveCourse && haveDate) {
      lines.push("MLA heading block (name, instructor, course, date).");
    } else {
      const missing = [
        !haveName && "student name",
        !haveInstr && "instructor",
        !haveCourse && "course",
        !haveDate && "date",
      ].filter((x): x is string => Boolean(x));
      lines.push(`MLA heading: missing ${missing.join(", ")}.`);
    }
  }
  if (apa && paper.runningHead) {
    lines.push("APA running head in the Word header on each page.");
    lines.push("APA running head top left and page number top right in the PDF.");
  } else if (paper.pageNumbers) {
    lines.push("Page numbers in the Word header and PDF (top right).");
  }
  if (paper.doubleSpaced && paper.timesNewRoman && paper.fontSizePt === 12) {
    lines.push("Times New Roman 12 pt and double spacing.");
  }
  if (paper.bodyFirstLineIndent) {
    lines.push("0.5 inch first-line indent on body paragraphs in Word and PDF.");
  }
  if (paper.referencePageBreak && paper.referenceLines?.length) {
    lines.push(`${mla ? "Works Cited" : "References"} on its own page with hanging indent in Word and PDF.`);
  }
  lines.push(`${insertedCount} in-text citation${insertedCount === 1 ? "" : "s"} added.`);
  return lines;
}

export function draftHashesMatch(
  stored: Record<string, string>,
  current: Record<string, string>,
): boolean {
  const keys = new Set([...Object.keys(stored), ...Object.keys(current)]);
  for (const key of keys) {
    if (stored[key] !== current[key]) return false;
  }
  return true;
}

/** Export uses a fresh build (with replayed student choices) when drafts still match stored hashes. */
export function formattedExportPaper(stored: FlowFormattingResult, fresh: FlowFormattingResult): StudentPaper {
  if (!draftHashesMatch(stored.sectionHashes, fresh.sectionHashes)) {
    return fresh.paper;
  }
  return fresh.paper;
}

export function formattingExportBytes(result: FlowFormattingResult, format: "docx" | "pdf"): Uint8Array {
  return format === "docx" ? studentDocx(result.paper) : studentPdf(result.paper);
}

export function parseFlowFormattingResult(raw: string | null | undefined): FlowFormattingResult | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as FlowFormattingResult;
    if (parsed?.v !== 1 || !parsed.paper?.sections) return null;
    if (!parsed.sectionHashes) parsed.sectionHashes = {};
    if (!parsed.studentFormattingChoices) parsed.studentFormattingChoices = { uncertainPicks: [] };
    return parsed;
  } catch {
    return null;
  }
}