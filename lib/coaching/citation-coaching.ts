// SOP: coaching only, never generate submission text

import {
  inTextCitationForReading,
  isStudentOpinionSentence,
  resolveReadingForSentence,
  shouldSkipCitation,
} from "@/lib/flow-checks/citation-claims";
import type { SavedReading } from "@/lib/flow-checks/formatting";
import { sentenceHasParentheticalCitation } from "@/lib/flow-checks/formatting";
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

/** Minimum in-text citations the assignment asks for, if stated. */
export function requiredCitationMinimum(
  requirements: AssignmentRequirements | null | undefined,
  assignmentText = "",
): number | null {
  const countMin = requirements?.requiredSources?.value?.countMin;
  if (countMin && countMin >= 1) return countMin;
  for (const row of requirements?.rubricCriteria?.value ?? []) {
    const name = row.name?.replace(/\s+/g, " ") ?? "";
    const m = name.match(/\b(\d{1,2})\s+(?:in-?text\s+)?citations?\b/i);
    if (m) return Number(m[1]);
    const m2 = name.match(/\bcite\s+(?:at\s+least\s+)?(\d{1,2})\b/i);
    if (m2) return Number(m2[1]);
  }
  const blob = assignmentText.replace(/\s+/g, " ");
  const sheet =
    blob.match(/\b(?:at\s+least\s+)?(\d{1,2})\s+(?:in-?text\s+)?citations?\b/i) ??
    blob.match(/\b(?:use|include)\s+(?:at\s+least\s+)?(\d{1,2})\s+(?:in-?text\s+)?citations?\b/i);
  if (sheet) return Number(sheet[1]);
  return null;
}

export function countInTextCitations(paperText: string): number {
  return extractInTextCitations(paperText).length;
}

export function citationCountGapMessage(required: number, found: number): string {
  const need = Math.max(0, required - found);
  if (need <= 0) return "";
  return `The assignment asks for at least ${required} in-text citations, and I count ${found} in your draft so far — that's about ${need} more at minimum. Want help placing them?`;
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

function draftWarrantsCitationHint(input: CitationCoachInput): boolean {
  const s = input.sentence.replace(/\s+/g, " ").trim();
  if (!s || sentenceHasParentheticalCitation(s)) return false;
  if (shouldSkipCitation(s) || isStudentOpinionSentence(s)) return false;
  if ((input.sourceIdeaIds?.length ?? 0) > 0) return true;
  if (input.readings.length && distinctivePhraseMatch(s, [...input.sourceTexts.values()].join(" "))) return true;
  for (const body of input.sourceTexts.values()) {
    if (stemOverlapHits(s, body) >= 5) return true;
  }
  return false;
}

/** Coaching line after a saved draft sentence; null when Pau should stay quiet. */
export function draftCitationCoachMessage(input: CitationCoachInput): string | null {
  if (!draftWarrantsCitationHint(input)) return null;
  const sentence = input.sentence.replace(/\s+/g, " ").trim();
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
  if (resolved.uncertain) {
    return "That line sounds like it draws on a source. If you want help finding a passage you can cite, just ask.";
  }
  const reading = resolved.reading;
  if (!reading) {
    if ((input.sourceIdeaIds?.length ?? 0) > 0) {
      return "That's a strong example from your reading — a quote or the article's own language would make it easy to cite. Want help?";
    }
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