/**
 * Pattern 1 facts for the Stage 1 summary card: Sections / Length / Citation
 * style, built only from stored requirements. Never invents a missing length
 * or citation style.
 * SOP: coaching only, never generate submission text.
 */
import type { AssignmentRequirements, CitationStyle, LengthValue } from "@/lib/assignment/schema";
import { paperTitleFromAssignmentSheet } from "@/lib/assignment/paper-title";
import {
  hostPathLabelForUrl,
  intakeSourceCheckDisplayLabel,
  isRejectedIntakeSourceLabel,
} from "@/lib/intake/source-check-label";
import type { IntakeSourceCheckEntry } from "@/lib/intake/source-check-types";
import { assignmentSectionsFromRequirements, type PaperSectionPlan } from "@/lib/stage1/assignment-sections";

export const SUMMARY_CARD_EYEBROW = "Here's what we found";
export const NOT_STATED = "Not stated in your assignment";

export type SummaryCardFacts = {
  title: string | null;
  sections: PaperSectionPlan[];
  length: string | null;
  lengthCaption: string | null;
  citation: string | null;
  citationNote: string | null;
  due: string | null;
  titlePage: "required" | "not required" | null;
  rubricCount: number | null;
  lengthMissing: boolean;
  citationMissing: boolean;
  /** Double spacing when the assignment states it. */
  spacing: string | null;
  sources: { title: string; author: string | null; year: string | null; url: string | null }[];
};

function pagesLabel(length: LengthValue): string | null {
  const a = length.pagesMin;
  const b = length.pagesMax ?? length.pagesMin;
  if (!a && !b) return null;
  if (a && b && a !== b) return `${a}–${b} pages`;
  const n = a || b!;
  return `${n} page${n === 1 ? "" : "s"}`;
}

function wordsLabel(length: LengthValue): string | null {
  const a = length.wordsMin;
  const b = length.wordsMax ?? length.wordsMin;
  if (!a && !b) return null;
  if (a && b && a !== b) return `${a.toLocaleString("en-US")}–${b.toLocaleString("en-US")} words`;
  const n = a || b!;
  return `${n.toLocaleString("en-US")} words`;
}

/** Length as the sheet stated it. Never derives a word range from a page count. */
export function lengthCardValue(length: LengthValue | null | undefined): { value: string; caption: string | null } | null {
  if (!length) return null;
  const pages = pagesLabel(length);
  const words = wordsLabel(length);
  if (pages) return { value: pages, caption: words ? `About ${words}` : null };
  if (words) return { value: words, caption: null };
  const raw = length.raw?.replace(/\s+/g, " ").trim();
  return raw ? { value: raw, caption: null } : null;
}

/** Spacing the assignment itself states. Nothing is invented when it is silent. */
export function spacingCardValue(rules: string[] | null | undefined, sheetText = ""): string | null {
  const blob = [...(rules ?? []), sheetText].join(" ");
  if (/\bdouble[- ]spaced\b/i.test(blob)) return "Double spaced";
  return null;
}

export function citationCardValue(
  style: CitationStyle | string | null | undefined,
  sheetText = "",
): string | null {
  if (/\bAPA\s*6(?:th)?(?:\s*ed\.?)?/i.test(sheetText)) return "APA 6th";
  const t = (style ?? "").toString().replace(/\s+/g, " ").trim();
  return t || null;
}

function knowsTitlePage(req: AssignmentRequirements): "required" | "not required" | null {
  const items = [...(req.structuralRequirements.value ?? []), ...(req.formattingRules.value ?? [])].join(" ");
  if (!items) return null;
  if (/(?:title|cover) page/i.test(items)) return "required";
  return null;
}

export function stripSummaryListMarker(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/^\s*[-*•]\s+/, "").replace(/^\s*\d+[.)]\s+/, "");
}

/** All-caps model topics → title case for the card (QA n=132 B). */
export function normalizeSummaryCardTitle(title: string): string {
  const t = title.replace(/\s+/g, " ").trim();
  if (t.length <= 4 || !/[A-Z]/.test(t) || t !== t.toUpperCase()) return t;
  return t.replace(/\b[a-zA-Z]+(?:'[a-z]+)?\b/g, (word, offset) => {
    const atStart = offset === 0;
    if (!atStart && word.length <= 3 && /^(?:of|the|and|for|to|in|on|at|by)$/i.test(word)) return word.toLowerCase();
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  });
}

function summarySourceTitle(row: {
  title?: string | null;
  url?: string | null;
}, check?: IntakeSourceCheckEntry): string {
  if (check) return intakeSourceCheckDisplayLabel(check);
  const title = (row.title ?? "").replace(/\s+/g, " ").trim();
  if (title && !isRejectedIntakeSourceLabel(title)) return title;
  const url = row.url?.trim();
  if (url && /^https?:\/\//i.test(url)) return hostPathLabelForUrl(url);
  return title;
}

export function summaryCardFacts(
  req: AssignmentRequirements,
  sheetText = "",
  namedSections?: string[] | null,
  intakeSourceChecks?: IntakeSourceCheckEntry[] | null,
): SummaryCardFacts {
  const topic = req.topic.value?.trim();
  const prompt = req.promptQuestion.value?.trim();
  const fromSheet = paperTitleFromAssignmentSheet(sheetText, topic || prompt || "");
  const picked =
    fromSheet ||
    (topic && stripSummaryListMarker(topic)) ||
    (prompt && stripSummaryListMarker(prompt)) ||
    "";
  const title = picked ? normalizeSummaryCardTitle(picked) : null;
  const sections = assignmentSectionsFromRequirements(req, { sheetText, namedByStudent: namedSections });
  const length = lengthCardValue(req.length.value);
  const citation = citationCardValue(req.citationStyle.value, sheetText);
  const due = req.dueDate.value?.replace(/\s+/g, " ").trim() || null;
  const rubricCount = req.rubricCriteria.value?.length ?? 0;
  const citeNote = [...(req.structuralRequirements.value ?? []), ...(req.formattingRules.value ?? [])]
    .find((x) => /works cited|references(?: page| list)?|bibliography/i.test(x));
  const readingRows = req.providedReadings.value ?? [];
  const studentSaved = readingRows.filter((row) => row.origin === "manual");
  const sourceRows = studentSaved.length ? studentSaved : readingRows;
  const checksByUrl = Object.fromEntries((intakeSourceChecks ?? []).map((entry) => [entry.url, entry]));
  const sources = sourceRows
    .map((row) => {
      const url = row.url?.trim() && /^https?:\/\//i.test(row.url.trim()) ? row.url.trim() : null;
      const title = summarySourceTitle(row, url ? checksByUrl[url] : undefined);
      return {
        title,
        author: row.author?.trim() || null,
        year: row.year?.trim() || null,
        url,
      };
    })
    .filter((row) => row.title);

  return {
    title,
    sections,
    length: length?.value ?? null,
    lengthCaption: length?.caption ?? null,
    citation,
    citationNote: citeNote ? citeNote.replace(/\s+/g, " ").trim() : null,
    due: due ? due.replace(/^due:?\s*/i, "") : null,
    titlePage: knowsTitlePage(req),
    rubricCount: rubricCount || null,
    lengthMissing: !length,
    citationMissing: !citation,
    spacing: spacingCardValue(req.formattingRules.value, sheetText),
    sources,
  };
}
