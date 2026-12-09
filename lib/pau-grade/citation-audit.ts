// SOP: coaching only, never generate submission text

import type { BibliographyEntry } from "@/lib/flow-checks/formatting";
import type { PauGradeCitationAudit } from "@/lib/pau-grade/types";

export type { PauGradeCitationAudit };

export type ParsedInTextCitation = {
  raw: string;
  authorKey: string | null;
  year: string | null;
};

const YEAR = /(19|20)\d{2}/;

function normalizeAuthorKey(author: string): string {
  const parts = author.trim().split(/\s+/).filter(Boolean);
  const last = parts[parts.length - 1] ?? author;
  return last.toLowerCase().replace(/[^a-z]/g, "");
}

function normalizeTitleKey(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function extractInTextCitations(bodyText: string): ParsedInTextCitation[] {
  const out: ParsedInTextCitation[] = [];
  const seen = new Set<string>();
  for (const match of bodyText.matchAll(/\(([^)]+)\)/g)) {
    const inner = match[1]?.trim() ?? "";
    if (!inner || inner.length > 160) continue;
    if (seen.has(inner)) continue;
    const titleYear = inner.match(/^(.{8,120}?),\s*((19|20)\d{2})$/);
    if (titleYear && titleYear[1]!.trim().split(/\s+/).length >= 3) {
      seen.add(inner);
      out.push({
        raw: inner,
        authorKey: null,
        year: titleYear[2]!,
      });
      continue;
    }
    const apa = inner.match(/^([A-Za-z][A-Za-z\s.'-]{0,60}?),\s*((19|20)\d{2})$/);
    if (apa) {
      seen.add(inner);
      out.push({
        raw: inner,
        authorKey: normalizeAuthorKey(apa[1]!),
        year: apa[2]!,
      });
      continue;
    }
    const mla = inner.match(/^([A-Za-z][A-Za-z\s.'-]{0,60}?)\s+((19|20)\d{2})$/);
    if (mla) {
      seen.add(inner);
      out.push({
        raw: inner,
        authorKey: normalizeAuthorKey(mla[1]!),
        year: mla[2]!,
      });
    }
  }
  return out;
}

export type BibliographyMatchKey = {
  readingTitle: string;
  authorKey: string | null;
  year: string | null;
  titleKey: string;
};

export function bibliographyMatchKeys(entry: BibliographyEntry): BibliographyMatchKey {
  const titleKey = normalizeTitleKey(entry.readingTitle);
  const year = entry.line.match(YEAR)?.[0] ?? null;
  const title = entry.readingTitle.replace(/\s+/g, " ").trim();
  const authorInTitle = title.match(/^([A-Za-z][A-Za-z\s.'-]{1,40})\s+\((19|20)\d{2}\)$/);
  const authorKey = authorInTitle ? normalizeAuthorKey(authorInTitle[1]!) : null;
  return {
    readingTitle: entry.readingTitle,
    authorKey,
    year,
    titleKey,
  };
}

function inTextMatchesBibliography(cite: ParsedInTextCitation, bib: BibliographyMatchKey): boolean {
  if (cite.authorKey && bib.authorKey && cite.year && bib.year) {
    return cite.authorKey === bib.authorKey && cite.year === bib.year;
  }
  if (!bib.authorKey && cite.year && bib.year && cite.year === bib.year) {
    const titleWords = bib.titleKey.split(/\s+/).filter((w) => w.length > 3);
    const citeBlob = cite.raw.toLowerCase();
    const hits = titleWords.filter((w) => citeBlob.includes(w)).length;
    return hits >= Math.min(2, titleWords.length);
  }
  if (!bib.authorKey && !cite.authorKey) {
    const titleWords = bib.titleKey.split(/\s+/).filter((w) => w.length > 3);
    const citeBlob = cite.raw.toLowerCase();
    return titleWords.length > 0 && titleWords.every((w) => citeBlob.includes(w) || bib.titleKey.includes(w));
  }
  return false;
}

export function runCitationAudit(input: {
  bodyTexts: string[];
  bibliography: BibliographyEntry[];
}): PauGradeCitationAudit {
  const body = input.bodyTexts.join("\n");
  const inText = extractInTextCitations(body);
  const bibliography = input.bibliography;
  if (!bibliography.length && !inText.length) {
    return {
      status: "nothing_to_check",
      notes: ["No saved readings and no in-text citations to compare."],
      orphanedInText: [],
      uncitedBibliography: [],
    };
  }
  const bibKeys = bibliography.map((entry) => bibliographyMatchKeys(entry));
  const orphanedInText: string[] = [];
  const matchedBib = new Set<string>();

  for (const cite of inText) {
    const hit = bibKeys.find((bib) => inTextMatchesBibliography(cite, bib));
    if (hit) matchedBib.add(hit.readingTitle);
    else orphanedInText.push(`(${cite.raw})`);
  }

  const uncitedBibliography = bibKeys.filter((bib) => !matchedBib.has(bib.readingTitle)).map((bib) => bib.readingTitle);

  const notes: string[] = [];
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
  if (!orphanedInText.length && !uncitedBibliography.length && (inText.length || bibliography.length)) {
    notes.push("In-text citations and your references list match.");
    return { status: "ok", notes, orphanedInText, uncitedBibliography };
  }
  if (!orphanedInText.length && !uncitedBibliography.length) {
    return {
      status: "nothing_to_check",
      notes: ["No saved readings and no in-text citations to compare."],
      orphanedInText: [],
      uncitedBibliography: [],
    };
  }
  return { status: "issues", notes, orphanedInText, uncitedBibliography };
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