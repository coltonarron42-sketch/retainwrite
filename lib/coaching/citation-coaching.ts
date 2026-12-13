// SOP: coaching only, never generate submission text

import {
  inTextCitationForReading,
  isStudentOpinionSentence,
  resolveReadingForSentence,
  sentenceAttributesSourceAuthor,
  shouldSkipCitation,
  sourceBodyMatchesSentenceAnchors,
} from "@/lib/flow-checks/citation-claims";
import type { SavedReading } from "@/lib/flow-checks/formatting";
import { readingNamedInSentence, sentenceHasParentheticalCitation } from "@/lib/flow-checks/formatting";
import { readingAuthorYear } from "@/lib/flow-checks/reading-details";
import { distinctivePhraseMatch, stemOverlapHits } from "@/lib/flow-checks/paraphrase-overlap";
import { extractInTextCitations, type ParsedInTextCitation } from "@/lib/pau-grade/citation-audit";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { sourceDisplayTitle } from "@/lib/intake/source-check-label";
import { normalizeIntakeSourceUrl, sourceTextBodyForReading } from "@/lib/intake/source-text-storage";
import { sameWork } from "@/lib/stage1/readings";

function citationStyleIsMla(citationStyle: string | null | undefined): boolean {
  return (citationStyle ?? "").toUpperCase().includes("MLA");
}

/** MLA parentheticals: (Author 12), (Lincoln), (Civil Disobedience 4), (Thoreau 5; King 3). */
export function extractMlaParentheticalCitations(bodyText: string): ParsedInTextCitation[] {
  const out: ParsedInTextCitation[] = [];
  const seen = new Set<string>();
  const push = (cite: ParsedInTextCitation) => {
    const key = `${cite.authorKey ?? ""}|${cite.titleInCite ?? ""}|${cite.year ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(cite);
  };
  for (const match of bodyText.matchAll(/\(([^)]+)\)/g)) {
    const inner = match[1]?.trim() ?? "";
    if (!inner || inner.length > 160) continue;
    if (/\b(19|20)\d{2}\b/.test(inner)) continue;
    for (const part of inner.split(/\s*;\s*/)) {
      const piece = part.trim();
      if (!piece) continue;
      const authorPage = piece.match(/^([A-Z][A-Za-z.' -]{0,58}?)(?:\s+(\d{1,4}))?$/);
      if (!authorPage) continue;
      const name = authorPage[1]!.trim();
      const words = name.split(/\s+/);
      if (words.length > 5) continue;
      const authorKey = name
        .toLowerCase()
        .replace(/[^a-z]/g, "")
        .slice(0, 40);
      if (words.length >= 2 && words.every((w) => /^[A-Z]/.test(w))) {
        push({
          display: `(${piece})`,
          authorKey: null,
          year: null,
          titleInCite: name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(),
        });
      } else {
        push({ display: `(${piece})`, authorKey, year: null });
      }
    }
  }
  return out;
}

function mlaCitationInstanceCount(paperText: string): number {
  let n = 0;
  for (const match of paperText.matchAll(/\(([^)]+)\)/g)) {
    const inner = match[1]?.trim() ?? "";
    if (!inner || inner.length > 160 || /\b(19|20)\d{2}\b/.test(inner)) continue;
    for (const part of inner.split(/\s*;\s*/)) {
      const piece = part.trim();
      if (/^[A-Z][A-Za-z.' -]{0,58}?(?:\s+\d{1,4})?$/.test(piece)) n += 1;
    }
  }
  return n;
}

function allInTextCitations(paperText: string, citationStyle?: string | null): ParsedInTextCitation[] {
  const out = [...extractInTextCitations(paperText)];
  if (!citationStyleIsMla(citationStyle)) return out;
  const seen = new Set(out.map((c) => `${c.authorKey}|${c.titleInCite}|${c.year}`));
  for (const cite of extractMlaParentheticalCitations(paperText)) {
    const key = `${cite.authorKey}|${cite.titleInCite}|${cite.year}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cite);
  }
  return out;
}

export type CitationCoachInput = {
  sentence: string;
  readings: SavedReading[];
  sourceTexts: Map<string, string>;
  citationStyle: string | null;
  sourceIdeaIds?: string[];
  paperText?: string;
  /** Source-check cache titles keyed by normalized URL. Display only. */
  intakeChecksByUrl?: Record<string, { url: string; cacheTitle: string }>;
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

export function countInTextCitations(paperText: string, citationStyle?: string | null): number {
  if (citationStyleIsMla(citationStyle)) {
    return mlaCitationInstanceCount(paperText) + extractInTextCitations(paperText).length;
  }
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

export function countDistinctSourcesCited(
  paperText: string,
  readings: SavedReading[],
  citationStyle?: string | null,
): number {
  const used = new Set<string>();
  const matchedCiteKeys = new Set<string>();
  const cites = allInTextCitations(paperText, citationStyle);
  const citeAuthors = new Set(cites.map((c) => c.authorKey).filter(Boolean) as string[]);
  for (const reading of readings) {
    const title = reading.title.replace(/\s+/g, " ").trim();
    if (!title) continue;
    const meta = readingAuthorYear(reading);
    const last = meta?.author
      ? meta.author.trim().split(/\s+/).pop()?.toLowerCase().replace(/[^a-z]/g, "") ?? ""
      : "";
    const authorHit =
      last.length >= 3 && [...citeAuthors].some((k) => k === last || k.includes(last) || last.includes(k));
    if (readingNamedInSentence(paperText, reading) || authorHit) {
      used.add(title);
      if (last.length >= 3) {
        for (const k of citeAuthors) {
          if (k === last || k.includes(last) || last.includes(k)) matchedCiteKeys.add(`a:${k}`);
        }
      }
      const normTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (normTitle) matchedCiteKeys.add(`t:${normTitle}`);
    }
  }
  for (const cite of cites) {
    const key = cite.authorKey
      ? `a:${cite.authorKey}`
      : cite.titleInCite
        ? `t:${cite.titleInCite}`
        : `d:${cite.display.toLowerCase()}`;
    if (matchedCiteKeys.has(key)) continue;
    matchedCiteKeys.add(key);
    used.add(key);
  }
  return used.size;
}

export function sourceBodyForReading(reading: SavedReading, sourceTexts: Map<string, string>): string {
  return sourceTextBodyForReading(reading, sourceTexts);
}

function sentenceLooksEmpirical(sentence: string): boolean {
  const t = sentence.replace(/\s+/g, " ").trim();
  if (/\b(found|showed|reported|demonstrated|revealed|observed|concluded|indicated)\b/i.test(t)) return true;
  if (/\b(no difference|compared|versus|vs\.|higher|lower|increased|decreased)\b/i.test(t)) return true;
  if (/\b\d+(\.\d+)?%?\b/.test(t)) return true;
  if (/\b(study|studies|trial|trials|survey|meta-analysis|experiment)\b/i.test(t) && /\b(rate|rates|result|results|effect|data)\b/i.test(t)) {
    return true;
  }
  return false;
}

export function sentenceLooksNormativeClaim(sentence: string): boolean {
  const t = sentence.replace(/\s+/g, " ").trim();
  if (/\b(I think|I believe|Personally|In my (?:view|opinion)|For me,)\b/i.test(t)) return true;
  if (/\b(ought to|shouldn't|should not)\b/i.test(t)) return true;
  if (/\bshould\b/i.test(t) && !sentenceLooksEmpirical(t)) return true;
  return false;
}

/** Weighted overlap for ranking citeable sentences (higher = stronger source tie). */
export function sourceCitationEvidenceScore(sentence: string, sourceBody: string): number {
  let score = stemOverlapHits(sentence, sourceBody);
  if (distinctivePhraseMatch(sentence, sourceBody)) score += 8;
  if (passageSnippetFromSource(sentence, sourceBody)) score += 10;
  if (sentenceLooksEmpirical(sentence)) score += 5;
  if (sentenceLooksNormativeClaim(sentence)) score -= 6;
  return score;
}

/** True when the sentence is tied to this reading via title or overlapping source text. */
function readingsWithLoadedText(readings: SavedReading[], sourceTexts: Map<string, string>): number {
  return readings.filter((r) => sourceBodyForReading(r, sourceTexts).trim()).length;
}

export function confirmedSourceMatch(
  sentence: string,
  reading: SavedReading,
  sourceTexts: Map<string, string>,
  readings?: SavedReading[],
): boolean {
  if (readingNamedInSentence(sentence, reading)) return true;
  const body = sourceBodyForReading(reading, sourceTexts);
  if (!body.trim()) return false;
  if (!sourceBodyMatchesSentenceAnchors(sentence, body)) return false;
  const passage = passageSnippetFromSource(sentence, body);
  const distinctive = distinctivePhraseMatch(sentence, body);
  if (sentenceLooksNormativeClaim(sentence)) {
    return Boolean(passage) || distinctive;
  }
  const score = sourceCitationEvidenceScore(sentence, body);
  const multi = readings ? readingsWithLoadedText(readings, sourceTexts) > 1 : false;
  const minScore = multi ? 8 : 4;
  return score >= minScore || distinctive || Boolean(passage);
}

export function coachDisplayTitleForReading(
  reading: SavedReading,
  intakeChecksByUrl?: Record<string, { url: string; cacheTitle: string }>,
): string {
  const stripped = reading.title.replace(/\s+by\s+.+$/i, "").trim();
  const url = reading.url?.trim();
  const check = url ? intakeChecksByUrl?.[normalizeIntakeSourceUrl(url)] : undefined;
  return sourceDisplayTitle({ title: stripped, url, cacheTitle: check?.cacheTitle });
}

export function comesFromCitationCoachLine(title: string): string {
  if (/[?!]\s*$/.test(title)) {
    return `That sounds like it comes from ${title} Consider citing it — want help?`;
  }
  return `That sounds like it comes from ${title}. Consider citing it — want help?`;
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

export function sentenceHasMlaCitation(sentence: string, citationStyle?: string | null): boolean {
  if (!citationStyleIsMla(citationStyle)) return false;
  return extractMlaParentheticalCitations(sentence).length > 0;
}

/** Coaching line after a saved draft sentence; null when Pau should stay quiet. */
export function draftCitationCoachMessage(input: CitationCoachInput): string | null {
  const sentence = input.sentence.replace(/\s+/g, " ").trim();
  if (!sentence || sentenceHasParentheticalCitation(sentence) || sentenceHasMlaCitation(sentence, input.citationStyle)) return null;
  if (shouldSkipCitation(sentence) || isStudentOpinionSentence(sentence)) return null;
  if (sentenceAttributesSourceAuthor(sentence, input.readings)) return null;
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
  if (
    !reading ||
    resolved.uncertain ||
    !confirmedSourceMatch(sentence, reading, input.sourceTexts, input.readings)
  ) {
    return null;
  }
  const body = sourceBodyForReading(reading, input.sourceTexts);
  const snippet = body ? passageSnippetFromSource(sentence, body) : null;
  const cite = inTextCitationForReading(reading, input.citationStyle);
  const title = coachDisplayTitleForReading(reading, input.intakeChecksByUrl);
  if (snippet && cite) {
    return `That's citeable — it lines up with ${title}. From your source: "${snippet}" You could support it with something like ${cite}. Want help working that in?`;
  }
  if (cite) {
    return `That's a good place for a citation from ${title} — something like ${cite} could work. Want help?`;
  }
  if (snippet) {
    return `That's citeable and matches ${title}. From your source: "${snippet}" Want help turning it into a citation?`;
  }
  return comesFromCitationCoachLine(title);
}

export function sectionTracksSourcesWithoutCitations(
  sectionText: string,
  sourceTexts: Map<string, string>,
  citationStyle?: string | null,
): boolean {
  const text = sectionText.replace(/\s+/g, " ").trim();
  if (!text || sentenceHasParentheticalCitation(text)) return false;
  if (allInTextCitations(text, citationStyle).length > 0) return false;
  for (const body of sourceTexts.values()) {
    if (!body.trim()) continue;
    if (stemOverlapHits(text, body) >= 9 || distinctivePhraseMatch(text, body)) return true;
  }
  return false;
}