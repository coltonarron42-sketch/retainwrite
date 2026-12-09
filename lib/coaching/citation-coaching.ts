// SOP: coaching only, never generate submission text

import {
  inTextCitationForReading,
  isStudentOpinionSentence,
  resolveReadingForSentence,
  shouldSkipCitation,
} from "@/lib/flow-checks/citation-claims";
import type { SavedReading } from "@/lib/flow-checks/formatting";
import { readingNamedInSentence, sentenceHasParentheticalCitation } from "@/lib/flow-checks/formatting";
import { readingAuthorYear } from "@/lib/flow-checks/reading-details";
import { distinctivePhraseMatch, stemOverlapHits } from "@/lib/flow-checks/paraphrase-overlap";
import { extractInTextCitations } from "@/lib/pau-grade/citation-audit";
import type { AssignmentRequirements } from "@/lib/assignment/schema";

export type CitationCoachInput = {
  sentence: string;
  readings: SavedReading[];
  sourceTexts: Map<string, string>;
  citationStyle: string | null;
  sourceIdeaIds?: string[];
  paperText?: string;
};

/** In-text citation minimum from rubric or sheet wording only (not source count). */
export function requiredInTextCitationMinimum(
  requirements: AssignmentRequirements | null | undefined,
  assignmentText = "",
): number | null {
  for (const row of requirements?.rubricCriteria?.value ?? []) {
    const name = row.name?.replace(/\s+/g, " ") ?? "";
    const m = name.match(/\b(\d{1,2})\s+(?:in-?text\s+)?citations?\b/i);
    if (m) return Number(m[1]);
    const m2 = name.match(/\bcite\s+(?:at\s+least\s+)?(\d{1,2})\s+(?:in-?text\s+)?citations?\b/i);
    if (m2) return Number(m2[1]);
  }
  const blob = assignmentText.replace(/\s+/g, " ");
  const sheet =
    blob.match(/\b(?:at\s+least\s+)?(\d{1,2})\s+(?:in-?text\s+)?citations?\b/i) ??
    blob.match(/\b(?:use|include)\s+(?:at\s+least\s+)?(\d{1,2})\s+(?:in-?text\s+)?citations?\b/i);
  if (sheet) return Number(sheet[1]);
  return null;
}

export function requiredSourceCountMinimum(requirements: AssignmentRequirements | null | undefined): number | null {
  const countMin = requirements?.requiredSources?.value?.countMin;
  if (countMin && countMin >= 1) return countMin;
  return null;
}

/** @deprecated Prefer requiredInTextCitationMinimum or requiredSourceCountMinimum. */
export function requiredCitationMinimum(
  requirements: AssignmentRequirements | null | undefined,
  assignmentText = "",
): number | null {
  return requiredInTextCitationMinimum(requirements, assignmentText) ?? requiredSourceCountMinimum(requirements);
}

export function countInTextCitations(paperText: string): number {
  return extractInTextCitations(paperText).length;
}

export function citationCountGapMessage(required: number, found: number): string {
  const need = Math.max(0, required - found);
  if (need <= 0) return "";
  return `The assignment asks for at least ${required} in-text citations, and I count ${found} in your draft so far — that's about ${need} more at minimum. Want help placing them?`;
}

export function sourceCountGapMessage(required: number, found: number): string {
  const need = Math.max(0, required - found);
  if (need <= 0) return "";
  const noun = found === 1 ? "source" : "sources";
  return `The assignment asks for at least ${required} sources, and I see ${found} distinct ${noun} cited in your draft so far — that's about ${need} more at minimum. Want help finding sources to cite?`;
}

export function countDistinctSourcesCited(paperText: string, readings: SavedReading[]): number {
  const used = new Set<string>();
  const cites = extractInTextCitations(paperText);
  const citeAuthors = new Set(cites.map((c) => c.authorKey).filter(Boolean) as string[]);
  for (const reading of readings) {
    const title = reading.title.replace(/\s+/g, " ").trim();
    if (!title) continue;
    if (readingNamedInSentence(paperText, reading)) {
      used.add(title);
      continue;
    }
    const meta = readingAuthorYear(reading);
    if (meta?.author) {
      const last = meta.author.trim().split(/\s+/).pop()?.toLowerCase().replace(/[^a-z]/g, "") ?? "";
      if (last.length >= 3 && [...citeAuthors].some((k) => k === last || k.includes(last) || last.includes(k))) {
        used.add(title);
      }
    }
  }
  return used.size;
}

/** True when the sentence is tied to this reading via title, author, or overlapping source text. */
export function confirmedSourceMatch(sentence: string, reading: SavedReading, sourceTexts: Map<string, string>): boolean {
  if (readingNamedInSentence(sentence, reading)) return true;
  const body = sourceTexts.get(reading.title) ?? "";
  if (!body.trim()) return false;
  return (
    stemOverlapHits(sentence, body) >= 4 ||
    distinctivePhraseMatch(sentence, body) ||
    Boolean(passageSnippetFromSource(sentence, body))
  );
}

/** Verbatim excerpt from source text only (never composed). */
export function passageSnippetFromSource(sentence: string, sourceBody: string, maxWords = 32): string | null {
  const body = sourceBody.replace(/\s+/g, " ").trim();
  if (!body || body.length < 40) return null;
  const words = sentence
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3);
  const bodyLower = body.toLowerCase();
  for (let len = Math.min(8, words.length); len >= 4; len--) {
    for (let i = 0; i + len <= words.length; i++) {
      const phrase = words.slice(i, i + len).join(" ");
      if (phrase.length < 16) continue;
      const idx = bodyLower.indexOf(phrase);
      if (idx < 0) continue;
      let start = body.lastIndexOf(". ", Math.max(0, idx - 120));
      start = start < 0 ? 0 : start + 2;
      let end = body.indexOf(". ", idx);
      if (end < 0) end = Math.min(body.length, idx + 240);
      else end += 1;
      let snippet = body.slice(start, end).trim();
      const parts = snippet.split(/\s+/);
      if (parts.length > maxWords) snippet = `${parts.slice(0, maxWords).join(" ")}…`;
      return snippet.length >= 24 ? snippet : null;
    }
  }
  return null;
}

/** Coaching line after a saved draft sentence; null when Pau should stay quiet. */
export function draftCitationCoachMessage(input: CitationCoachInput): string | null {
  const sentence = input.sentence.replace(/\s+/g, " ").trim();
  if (!sentence || sentenceHasParentheticalCitation(sentence)) return null;
  if (shouldSkipCitation(sentence) || isStudentOpinionSentence(sentence)) return null;
  const paperText = input.paperText ?? sentence;
  const shared = new Set<string>();
  const resolved = resolveReadingForSentence({
    sentence,
    readings: input.readings,
    carry: null,
    sourceTexts: input.sourceTexts,
    paperText,
    sharedWords: shared,
  });
  const reading = resolved.reading;
  if (!reading || resolved.uncertain || !confirmedSourceMatch(sentence, reading, input.sourceTexts)) {
    return null;
  }
  const body = input.sourceTexts.get(reading.title) ?? "";
  const snippet = body ? passageSnippetFromSource(sentence, body) : null;
  const cite = inTextCitationForReading(reading, input.citationStyle);
  const title = reading.title.replace(/\s+by\s+.+$/i, "").trim();
  if (snippet && cite) {
    return `That's citeable — it lines up with ${title}. From your source: "${snippet}" You could support it with something like ${cite}. Want help working that in?`;
  }
  if (cite) {
    return `That's a good place for a citation from ${title} — something like ${cite} could work. Want help?`;
  }
  if (snippet) {
    return `That's citeable and matches ${title}. From your source: "${snippet}" Want help turning it into a citation?`;
  }
  return `That sounds like it comes from ${title}. Consider citing it — want help?`;
}

export function sectionTracksSourcesWithoutCitations(sectionText: string, sourceTexts: Map<string, string>): boolean {
  const text = sectionText.replace(/\s+/g, " ").trim();
  if (!text || sentenceHasParentheticalCitation(text)) return false;
  if (extractInTextCitations(text).length > 0) return false;
  for (const body of sourceTexts.values()) {
    if (!body.trim()) continue;
    if (stemOverlapHits(text, body) >= 9 || distinctivePhraseMatch(text, body)) return true;
  }
  return false;
}