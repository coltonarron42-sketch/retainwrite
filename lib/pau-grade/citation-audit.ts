// SOP: coaching only, never generate submission text

import {
  bibliographyLine,
  literalAuthorFromSaved,
  type BibliographyEntry,
  type LiteralAuthor,
  type SavedReading,
} from "@/lib/flow-checks/formatting";
import type { PauGradeCitationAudit } from "@/lib/pau-grade/types";

export type { PauGradeCitationAudit };

export type ParsedInTextCitation = {
  display: string;
  authorKey: string | null;
  year: string | null;
  /** Long title inside a parenthetical citation. */
  titleInCite?: string | null;
};

const YEAR = /\b(19|20)\d{2}\b/;

export type CitationAuditBibliographyEntry = BibliographyEntry & {
  literalAuthor: string | null;
  literalYear: string | null;
};

/**
 * Like literalAuthorFromSaved, but parses "by Author" only from the saved title so
 * publication names in notes are not absorbed into the author (audit-only; Flow checks
 * keeps the shared helper unchanged).
 */
export function literalAuthorForCitationAudit(reading: SavedReading): LiteralAuthor | null {
  const fromShared = literalAuthorFromSaved(reading);
  const title = reading.title.replace(/\s+/g, " ").trim();
  const notes = (reading.notes ?? "").replace(/\s+/g, " ").trim();
  const byInTitle = title.match(/\bby\s+([A-Za-z][A-Za-z\s.'-]{1,48})\s*$/i);
  if (byInTitle) {
    const author = byInTitle[1]!.trim();
    if (author.split(/\s+/).length <= 4 && author.length >= 2) {
      const year = `${title} ${notes}`.match(YEAR)?.[0] ?? null;
      return { author, year };
    }
  }
  return fromShared;
}

export function enrichBibliographyForAudit(
  bibliography: BibliographyEntry[],
  readings: SavedReading[],
): CitationAuditBibliographyEntry[] {
  const byTitle = new Map(
    readings.map((reading) => [reading.title.replace(/\s+/g, " ").trim(), reading]),
  );
  return bibliography.map((entry) => {
    const reading = byTitle.get(entry.readingTitle);
    const literal = reading ? literalAuthorForCitationAudit(reading) : null;
    const blob = reading ? `${reading.title} ${reading.notes ?? ""}` : entry.line;
    const yearFromSaved = blob.match(YEAR)?.[0] ?? null;
    return {
      ...entry,
      literalAuthor: literal?.author ?? null,
      literalYear: literal?.year ?? yearFromSaved,
    };
  });
}

function normalizeAuthorKey(author: string): string {
  const parts = author.trim().split(/\s+/).filter(Boolean);
  const last = parts[parts.length - 1] ?? author;
  return last.toLowerCase().replace(/[^a-z]/g, "");
}

function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/\s+by\s+.+$/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function citationKey(cite: ParsedInTextCitation): string {
  return `${cite.authorKey ?? ""}|${cite.year ?? ""}|${cite.display}`;
}

const NARRATIVE_NON_NAMES = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "by",
  "for",
  "from",
  "in",
  "is",
  "it",
  "of",
  "on",
  "or",
  "published",
  "spring",
  "summer",
  "fall",
  "autumn",
  "winter",
  "the",
  "this",
  "that",
  "was",
  "were",
  "when",
  "while",
  "with",
]);

function looksLikeNarrativeAuthor(word: string): boolean {
  if (!/^[A-Z]/.test(word)) return false;
  const stem = word.split(/[.'-]/)[0]!.toLowerCase();
  return !NARRATIVE_NON_NAMES.has(stem);
}

export function extractInTextCitations(bodyText: string): ParsedInTextCitation[] {
  const out: ParsedInTextCitation[] = [];
  const seen = new Set<string>();

  const push = (cite: ParsedInTextCitation) => {
    const key = citationKey(cite);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(cite);
  };

  for (const match of bodyText.matchAll(
    /\b([A-Z][A-Za-z.'-]{0,49})\s+\(((19|20)\d{2})\)(?=[\s,.;:!?]|$)/g,
  )) {
    if (!looksLikeNarrativeAuthor(match[1]!)) continue;
    push({
      display: `${match[1]} (${match[2]})`,
      authorKey: normalizeAuthorKey(match[1]!),
      year: match[2]!,
    });
  }

  for (const match of bodyText.matchAll(/\(([^)]+)\)/g)) {
    const inner = match[1]?.trim() ?? "";
    if (!inner || inner.length > 160) continue;
    if (/^(19|20)\d{2}$/.test(inner)) continue;

    const titleYear = inner.match(/^(.{8,120}?),\s*((19|20)\d{2})$/);
    if (titleYear && titleYear[1]!.trim().split(/\s+/).length >= 3) {
      push({
        display: `(${inner})`,
        authorKey: null,
        year: titleYear[2]!,
        titleInCite: normalizeTitleKey(titleYear[1]!),
      });
      continue;
    }
    const apa = inner.match(/^([A-Za-z][A-Za-z\s.'-]{0,60}?),\s*((19|20)\d{2})$/);
    if (apa) {
      push({
        display: `(${inner})`,
        authorKey: normalizeAuthorKey(apa[1]!),
        year: apa[2]!,
      });
      continue;
    }
    const mla = inner.match(/^([A-Za-z][A-Za-z\s.'-]{0,60}?)\s+((19|20)\d{2})$/);
    if (mla) {
      push({
        display: `(${inner})`,
        authorKey: normalizeAuthorKey(mla[1]!),
        year: mla[2]!,
      });
    }
  }
  return out;
}

function bibAuthorKey(bib: CitationAuditBibliographyEntry): string | null {
  if (!bib.literalAuthor) return null;
  return normalizeAuthorKey(bib.literalAuthor);
}

function titleLiterallyInCite(cite: ParsedInTextCitation, bib: CitationAuditBibliographyEntry): boolean {
  const titleKey = normalizeTitleKey(bib.readingTitle);
  if (!titleKey || titleKey.length < 8) return false;
  const citeBlob =
    (cite.titleInCite ?? cite.display).toLowerCase().replace(/[()]/g, " ");
  if (citeBlob.includes(titleKey)) return true;
  if (cite.year && bib.literalYear && cite.year === bib.literalYear) {
    const words = titleKey.split(/\s+/).filter((w) => w.length > 3);
    const hits = words.filter((w) => citeBlob.includes(w)).length;
    return words.length > 0 && hits >= words.length;
  }
  return false;
}

function inTextMatchesBibliography(
  cite: ParsedInTextCitation,
  bib: CitationAuditBibliographyEntry,
): boolean {
  const authorKey = bibAuthorKey(bib);
  if (authorKey && cite.authorKey) {
    if (cite.authorKey !== authorKey) return false;
    if (bib.literalYear && cite.year) return bib.literalYear === cite.year;
    return true;
  }
  if (!authorKey && !cite.authorKey) {
    return titleLiterallyInCite(cite, bib);
  }
  return false;
}

/** Whether this bibliography row can be compared to this specific in-text citation. */
function bibliographyEntryComparableToCite(
  cite: ParsedInTextCitation,
  bib: CitationAuditBibliographyEntry,
): boolean {
  if (bibAuthorKey(bib)) return true;
  if (cite.titleInCite) return true;
  if (cite.authorKey) return false;
  return titleLiterallyInCite(cite, bib);
}

function citationOrphanDecidable(
  cite: ParsedInTextCitation,
  bibliography: CitationAuditBibliographyEntry[],
): boolean {
  if (!bibliography.length) return true;
  return bibliography.every((bib) => bibliographyEntryComparableToCite(cite, bib));
}

function bibliographyIsCheckable(
  bib: CitationAuditBibliographyEntry,
  bodyLower: string,
): boolean {
  if (bibAuthorKey(bib)) return true;
  const titleKey = normalizeTitleKey(bib.readingTitle);
  if (titleKey.length >= 8 && bodyLower.includes(titleKey)) return true;
  return false;
}

export function runCitationAudit(input: {
  bodyTexts: string[];
  bibliography: CitationAuditBibliographyEntry[];
}): PauGradeCitationAudit {
  const body = input.bodyTexts.join("\n");
  const bodyLower = body.toLowerCase();
  const inText = extractInTextCitations(body);
  const bibliography = input.bibliography;

  const cannotCheckBibliography = bibliography
    .filter((bib) => !bibliographyIsCheckable(bib, bodyLower))
    .map((bib) => bib.readingTitle);

  if (!bibliography.length && !inText.length) {
    return {
      status: "nothing_to_check",
      notes: ["No saved readings and no in-text citations to compare."],
      orphanedInText: [],
      uncitedBibliography: [],
      cannotCheckBibliography: [],
    };
  }

  const checkableBib = bibliography.filter((bib) => bibliographyIsCheckable(bib, bodyLower));
  const orphanedInText: string[] = [];
  const matchedBib = new Set<string>();

  for (const cite of inText) {
    if (!citationOrphanDecidable(cite, bibliography)) continue;
    const hit = bibliography.find((bib) => inTextMatchesBibliography(cite, bib));
    if (hit) matchedBib.add(hit.readingTitle);
    else orphanedInText.push(cite.display);
  }

  const uncitedBibliography = bibliography
    .filter((bib) => bibAuthorKey(bib) && bibliographyIsCheckable(bib, bodyLower))
    .filter((bib) => !matchedBib.has(bib.readingTitle))
    .map((bib) => bib.readingTitle);

  const notes: string[] = [];
  if (cannotCheckBibliography.length) {
    notes.push(
      `These saved readings still need author details (or a clear title in your paper) before Pau can check citations: ${cannotCheckBibliography.join("; ")}.`,
    );
  }
  if (orphanedInText.length) {
    notes.push(
      `These in-text citations are not on your references list yet: ${orphanedInText.join(", ")}.`,
    );
  }
  if (uncitedBibliography.length) {
    notes.push(
      `These references have no matching in-text citation in your paper: ${uncitedBibliography.join("; ")}.`,
    );
  }
  if (!orphanedInText.length && !uncitedBibliography.length && !cannotCheckBibliography.length) {
    if (inText.length || checkableBib.length) {
      notes.push("In-text citations and your references list match.");
      return {
        status: "ok",
        notes,
        orphanedInText,
        uncitedBibliography,
        cannotCheckBibliography,
      };
    }
  }
  if (
    !orphanedInText.length &&
    !uncitedBibliography.length &&
    cannotCheckBibliography.length &&
    !inText.length
  ) {
    return {
      status: "nothing_to_check",
      notes,
      orphanedInText,
      uncitedBibliography,
      cannotCheckBibliography,
    };
  }
  if (!orphanedInText.length && !uncitedBibliography.length && cannotCheckBibliography.length) {
    return {
      status: "ok",
      notes,
      orphanedInText,
      uncitedBibliography,
      cannotCheckBibliography,
    };
  }
  if (!orphanedInText.length && !uncitedBibliography.length && !inText.length && !bibliography.length) {
    return {
      status: "nothing_to_check",
      notes: ["No saved readings and no in-text citations to compare."],
      orphanedInText: [],
      uncitedBibliography: [],
      cannotCheckBibliography: [],
    };
  }
  return {
    status: orphanedInText.length || uncitedBibliography.length ? "issues" : "ok",
    notes,
    orphanedInText,
    uncitedBibliography,
    cannotCheckBibliography,
  };
}

const REFS_SECTION_TITLES = new Set(["references", "works cited", "bibliography"]);

export function bodySectionsFromStudentPaper(
  sections: { title: string; text: string }[],
): { bodyTexts: string[]; bibliographyLines: string[] } {
  const bodyTexts: string[] = [];
  let bibliographyLines: string[] = [];
  for (const section of sections) {
    const title = section.title.replace(/\s+/g, " ").trim().toLowerCase();
    if (REFS_SECTION_TITLES.has(title)) {
      bibliographyLines = section.text
        .split("\n")
        .map((line) => line.replace(/\s+/g, " ").trim())
        .filter(Boolean);
      continue;
    }
    if (section.text.trim()) bodyTexts.push(section.text);
  }
  return { bodyTexts, bibliographyLines };
}

/** For tests: build audit bibliography from saved readings only. */
export function bibliographyFromReadings(
  readings: SavedReading[],
  citationStyle: string | null = "APA 7",
): CitationAuditBibliographyEntry[] {
  const lines = readings
    .filter((r) => r.title?.trim())
    .map((r) => bibliographyLine(r, citationStyle));
  return enrichBibliographyForAudit(lines, readings);
}