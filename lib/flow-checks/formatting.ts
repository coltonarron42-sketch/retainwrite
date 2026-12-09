// SOP: coaching only, never generate submission text

import type { StudentPaper } from "@/lib/papers/student-paper";
import { studentDocx, studentPaperFromSaved, studentPdf } from "@/lib/papers/student-paper";
import { splitSentences } from "@/lib/text/sentences";

export type SavedReading = { title: string; url?: string | null; notes?: string | null };

export type FlowFormattingResult = {
  v: 1;
  at: number;
  paper: StudentPaper;
  bibliography: BibliographyEntry[];
  missingDetails: string[];
  insertedCitations: { readingTitle: string; sectionKey: string }[];
};

export type BibliographyEntry = {
  readingTitle: string;
  line: string;
  needsDetails: boolean;
};

const YEAR_IN_TEXT = /\b(19|20)\d{2}\b/;

function significantWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3);
}

/** Title must appear clearly in sentence or locked notes; never invent author/year. */
export function readingMentionedInText(reading: SavedReading, haystack: string): boolean {
  const title = reading.title.replace(/\s+/g, " ").trim();
  if (!title || title.length < 4) return false;
  const lower = haystack.toLowerCase();
  if (lower.includes(title.toLowerCase())) return true;
  const words = significantWords(title);
  if (words.length < 2) return false;
  const hits = words.filter((w) => lower.includes(w)).length;
  return hits >= Math.min(3, words.length);
}

export function bibliographyLine(reading: SavedReading, citationStyle: string | null): BibliographyEntry {
  const title = reading.title.replace(/\s+/g, " ").trim();
  const notes = (reading.notes ?? "").replace(/\s+/g, " ").trim();
  const url = (reading.url ?? "").trim();
  const blob = `${title} ${notes}`;
  const yearMatch = blob.match(YEAR_IN_TEXT);
  const year = yearMatch ? yearMatch[0] : null;
  const style = (citationStyle ?? "APA").toUpperCase();
  const needsDetails = !year && !url;
  if (style.includes("MLA")) {
    const line = year
      ? `${title}. ${year}.${url ? ` ${url}` : ""}`
      : `${title}.${url ? ` ${url}` : ""}${needsDetails ? " (add author and publication details)" : ""}`;
    return { readingTitle: title, line: line.trim(), needsDetails };
  }
  const line = year
    ? `${title}. (${year}).${url ? ` ${url}` : ""}`
    : `${title}.${url ? ` ${url}` : ""}${needsDetails ? " (add author and publication details)" : ""}`;
  return { readingTitle: title, line: line.trim(), needsDetails };
}

export function inTextCitation(reading: SavedReading, citationStyle: string | null): string | null {
  const entry = bibliographyLine(reading, citationStyle);
  if (entry.needsDetails && !(reading.url ?? "").trim()) return null;
  const title = reading.title.replace(/\s+/g, " ").trim();
  const notes = `${title} ${reading.notes ?? ""}`;
  const year = notes.match(YEAR_IN_TEXT)?.[0];
  const style = (citationStyle ?? "APA").toUpperCase();
  if (style.includes("MLA")) {
    if (!year) return null;
    return `(${title}, ${year})`;
  }
  if (year) return `(${title}, ${year})`;
  if ((reading.url ?? "").trim()) return `(${title}, n.d.)`;
  return null;
}

function insertCitationBeforeTerminalPunctuation(sentence: string, citation: string): string {
  const trimmed = sentence.trim();
  const m = trimmed.match(/^(.*?)([.!?])?$/);
  const body = (m?.[1] ?? trimmed).trimEnd();
  const punct = m?.[2] ?? ".";
  if (body.includes(citation)) return trimmed;
  return `${body} ${citation}${punct}`;
}

export function applyReadingsToSections(input: {
  sections: { key: string; title: string; ideas?: string[] | null; status?: string | null }[];
  drafts: Record<string, string | null | undefined>;
  readings: SavedReading[];
  citationStyle: string | null;
}): { drafts: Record<string, string>; inserted: FlowFormattingResult["insertedCitations"] } {
  const out: Record<string, string> = {};
  const inserted: FlowFormattingResult["insertedCitations"] = [];
  for (const section of input.sections) {
    if ((section.status ?? "confirmed") !== "confirmed") continue;
    const base = (input.drafts[section.key] ?? "").trim();
    if (!base) {
      out[section.key] = base;
      continue;
    }
    const locked = (section.ideas ?? []).join(" ");
    const sentences = splitSentences(base);
    const next = sentences.map((sentence) => {
      let line = sentence;
      for (const reading of input.readings) {
        const cite = inTextCitation(reading, input.citationStyle);
        if (!cite) continue;
        if (readingMentionedInText(reading, `${sentence} ${locked}`)) {
          line = insertCitationBeforeTerminalPunctuation(line, cite);
          inserted.push({ readingTitle: reading.title, sectionKey: section.key });
        }
      }
      return line;
    });
    out[section.key] = next.join(" ");
  }
  return { drafts: out, inserted };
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
}): FlowFormattingResult {
  const readings = input.readings.filter((r) => r.title?.trim());
  const bibliography = readings.map((r) => bibliographyLine(r, input.citationStyle ?? null));
  const missingDetails = bibliography.filter((row) => row.needsDetails).map((row) => row.readingTitle);
  const cited = applyReadingsToSections({
    sections: input.sections,
    drafts: input.drafts,
    readings,
    citationStyle: input.citationStyle ?? null,
  });
  let paper = studentPaperFromSaved({
    title: input.title,
    studentName: input.studentName,
    course: input.course,
    due: input.due,
    citationStyle: input.citationStyle,
    formattingRules: input.formattingRules,
    assignmentText: input.assignmentText,
    sections: input.sections.map((s) => ({
      key: s.key,
      title: s.title,
      ideas: s.ideas,
      status: s.status,
    })),
    drafts: cited.drafts,
    studentSavedOnly: true,
  });
  if (bibliography.length) {
    const refsTitle =
      (input.citationStyle ?? "").toUpperCase().includes("MLA") ? "Works Cited" : "References";
    const refsBody = bibliography.map((row) => row.line).join("\n");
    paper = {
      ...paper,
      sections: [...paper.sections, { title: refsTitle, text: refsBody }],
    };
  }
  return {
    v: 1,
    at: Date.now(),
    paper,
    bibliography,
    missingDetails,
    insertedCitations: cited.inserted,
  };
}

export function formattingExportBytes(result: FlowFormattingResult, format: "docx" | "pdf"): Uint8Array {
  return format === "docx" ? studentDocx(result.paper) : studentPdf(result.paper);
}

export function parseFlowFormattingResult(raw: string | null | undefined): FlowFormattingResult | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as FlowFormattingResult;
    if (parsed?.v !== 1 || !parsed.paper?.sections) return null;
    return parsed;
  } catch {
    return null;
  }
}