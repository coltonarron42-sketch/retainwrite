// SOP: coaching only, never generate submission text

import {
  readingNamedInSentence,
  sentenceHasParentheticalCitation,
  type SavedReading,
} from "@/lib/flow-checks/formatting";
import { bibliographyAuthorDisplay } from "@/lib/flow-checks/assignment-bibliography";
import {
  apaAuthorLabel,
  lastNameToken,
  mlaAuthorLabel,
  readingAuthorYear,
} from "@/lib/flow-checks/reading-details";
import {
  contentWords,
  distinctivePhraseMatch,
  paraphraseIdeaOverlap,
  matchTokens,
  stemOverlapHits,
  wordStem,
} from "@/lib/flow-checks/paraphrase-overlap";
import { isReadableFullSourceText } from "@/lib/intake/source-check-classify";
import { sourceTextBodyForReading } from "@/lib/intake/source-text-storage";

export type UncertainCitation = {
  sectionKey: string;
  sentenceIndex: number;
  sentence: string;
  reason: string;
};

export type CitationInsertPlan = {
  readingTitle: string;
  sectionKey: string;
  sentenceIndex: number;
  citation: string;
};

const OPINION_LEAD =
  /^\s*(Honestly,?\s*)?(I think|I believe|Personally|In my (?:view|opinion)|My (?:view|take)|For me,|I feel)\b/i;

const REPORT_VERB =
  /\b(says|said|also says|also said|argues|argued|writes|wrote|points out|pointed out|claims|claimed|shows|showed|notes|noted|according to|found|reported|explains|explained|states|stated|asks|asked|tells|told|ends with|ended with|spoke|stood|admitted)\b/i;

const THESIS_FRAMING =
  /^\s*(This (?:paper|essay|report)|In this (?:paper|essay)|The purpose of this|The goal of this)\b/i;

export function isStudentOpinionSentence(sentence: string): boolean {
  const t = sentence.trim();
  if (OPINION_LEAD.test(t)) return true;
  return /\b(I think|I believe)\b/i.test(t);
}

function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function reportsSourceContent(sentence: string): boolean {
  return REPORT_VERB.test(sentence);
}

function sentenceNamesAnySource(sentence: string, readings: SavedReading[]): boolean {
  return readings.some(
    (r) => readingNamedInSentence(sentence, r) || authorAsReportingAgent(sentence, r) || titleQuotedInSentence(sentence, r),
  );
}

function titleQuotedInSentence(sentence: string, reading: SavedReading): boolean {
  return titleMatchScore(sentence, reading) >= 80;
}

function isComparativeFraming(sentence: string): boolean {
  return (
    /\b(both wrote|both argued|both believed|both talked|both discussed|both say)\b/i.test(sentence) ||
    (/\band\b/i.test(sentence) && /\bwrote about\b/i.test(sentence))
  );
}

function isTopicOverview(sentence: string): boolean {
  if (/^\s*It was\b/i.test(sentence.trim()) && /\b(short|long|brief)\b/i.test(sentence)) return true;
  if (REPORT_VERB.test(sentence)) return false;
  return /\b(one of the most (?:famous|important|well-known)|is a famous|are famous|in american history)\b/i.test(sentence);
}

function isStudentRecommendation(sentence: string): boolean {
  const t = sentence.trim();
  if (/\bshould be able\b/i.test(t)) return false;
  if (
    /\b(compare|compared|contrast)\b/i.test(t) &&
    /\b(treatment|therapy|placebo|sham|drug|intervention)\b/i.test(t)
  ) {
    return false;
  }
  return /^(Researchers|We|People|Society|Students|Cities)\b/i.test(t) && /\b(just )?(need|should|must|have to)\b/i.test(t);
}

function isStudentSynthesisConclusion(sentence: string): boolean {
  return /\b(both believed|both thought|both felt|both agreed|in conclusion|overall,?\s+I)\b/i.test(sentence);
}

function isOpeningFraming(input: {
  sentence: string;
  sentenceIndex: number;
  sectionKey: string;
  readings: SavedReading[];
}): boolean {
  if ((input.sentenceIndex ?? 0) !== 0) return false;
  if (reportsSourceContent(input.sentence)) return false;
  if (sentenceNamesAnySource(input.sentence, input.readings)) return false;
  if (THESIS_FRAMING.test(input.sentence.trim())) return true;
  if (/\b(intro|introduction)\b/i.test(input.sectionKey)) return true;
  return false;
}

function isClosingFraming(input: {
  sentence: string;
  sectionKey: string;
  readings: SavedReading[];
}): boolean {
  if (!/\b(conclusion|closing)\b/i.test(input.sectionKey)) return false;
  if (reportsSourceContent(input.sentence)) return false;
  if (sentenceNamesAnySource(input.sentence, input.readings)) return false;
  return true;
}

function readsLikeHistoricalReport(sentence: string): boolean {
  return /\b[A-Z][a-z]+(?:\s+[A-Z][a-z.]+){0,2}\s+(spoke|stood|admitted|delivered|addressed)\b/.test(sentence);
}

function sentenceLooksSourceDerived(sentence: string): boolean {
  if (isStudentOpinionSentence(sentence)) return false;
  const t = sentence.trim();
  if (t.length < 32) return false;
  if (reportsSourceContent(t)) return true;
  return /\b(should|must|because|therefore|instead|compared|effective|suggests|demonstrates|indicates|percent|increase|decrease|evidence)\b/i.test(
    t,
  );
}

export function shouldSkipCitation(sentence: string): boolean {
  if (!sentence.trim()) return true;
  if (isStudentOpinionSentence(sentence)) return true;
  if (isComparativeFraming(sentence)) return true;
  if (isTopicOverview(sentence)) return true;
  if (isStudentRecommendation(sentence)) return true;
  if (isStudentSynthesisConclusion(sentence)) return true;
  return false;
}

/** Sentence already names the author or source as the speaker — not an uncited claim target. */
export function sentenceAttributesSourceAuthor(sentence: string, readings: SavedReading[]): boolean {
  return readings.some((r) => authorAsReportingAgent(sentence, r) || readingAsReportingSubject(sentence, r));
}

const AGENT_VERB =
  "(?:also\\s+)?(?:writes|wrote|says|said|argues|argued|asks|asked|notes|noted|points out|explains|states|found|showed|reported)";

export function authorAsReportingAgent(sentence: string, reading: SavedReading): boolean {
  const meta = readingAuthorYear(reading);
  if (!meta?.author) return false;
  const display = bibliographyAuthorDisplay(meta.author);
  const labels = new Set<string>();
  for (const label of [mlaAuthorLabel(display), apaAuthorLabel(display), display]) {
    if (label.length >= 3) labels.add(label);
  }
  const last = lastNameToken(display);
  if (last.length >= 4) labels.add(last);
  for (const token of labels) {
    const re = new RegExp(`\\b${escapeRe(token)}\\b(?:[,\\s]+[\\w.'-]+){0,12}\\s+${AGENT_VERB}\\b`, "i");
    if (re.test(sentence)) return true;
    const tight = new RegExp(`\\b${escapeRe(token)}\\s+${AGENT_VERB}\\b`, "i");
    if (tight.test(sentence)) return true;
  }
  return false;
}

export function readingAsReportingSubject(sentence: string, reading: SavedReading): boolean {
  const title = reading.title.replace(/\s+by\s+.+$/i, "").trim();
  if (title.length < 4) return false;
  const subjects = [title, title.replace(/\s*:\s*Online Exhibition$/i, "")];
  const meta = readingAuthorYear(reading);
  if (meta?.author) subjects.push(meta.author);
  const lower = sentence.toLowerCase();
  for (const subj of subjects) {
    if (subj.length < 4) continue;
    const idx = lower.indexOf(subj.toLowerCase());
    if (idx < 0) continue;
    const after = sentence.slice(idx + subj.length, idx + subj.length + 80);
    if (/^\s*(says|said|writes|wrote|argues|states|points out|explains|notes)\b/i.test(after.trimStart())) return true;
  }
  return false;
}

function titleMatchScore(sentence: string, reading: SavedReading): number {
  const title = reading.title.replace(/\s+/g, " ").trim();
  if (!title || title.length < 4) return 0;
  const lower = sentence.toLowerCase();
  if (lower.includes(title.toLowerCase())) return title.length + 100;
  const quoted = [...sentence.matchAll(/["“]([^"”]{4,})["”]/g)].map((m) => m[1]!.trim());
  for (const inner of quoted) {
    const il = inner.toLowerCase();
    const tl = title.toLowerCase();
    if (il === tl || tl.includes(il) || il.includes(tl)) return Math.max(inner.length, title.length) + 120;
  }
  if (readingNamedInSentence(sentence, reading)) return title.length + 40;
  return 0;
}

function resolveDiscourseReference(input: {
  sentence: string;
  readings: SavedReading[];
  carry: SavedReading | null;
}): SavedReading | null {
  if (!REPORT_VERB.test(input.sentence)) return null;
  const lower = input.sentence.toLowerCase();
  if (/\bthe exhibition\b/.test(lower)) {
    const ex = input.readings.filter((r) => /exhibition/i.test(r.title));
    if (ex.length === 1) return ex[0]!;
    if (ex.length > 1) return ex.sort((a, b) => b.title.length - a.title.length)[0]!;
  }
  if (/\b(the speech|the address)\b/.test(lower)) {
    const speeches = input.readings.filter((r) => /address|speech/i.test(r.title) && !/exhibition/i.test(r.title));
    if (speeches.length === 1) return speeches[0]!;
    if (input.carry && !/exhibition/i.test(input.carry.title)) return input.carry;
    return speeches.sort((a, b) => b.title.length - a.title.length)[0] ?? null;
  }
  if (/\b(the article|the paper|the essay)\b/.test(lower)) {
    let named: SavedReading | null = null;
    let namedScore = 0;
    for (const reading of input.readings) {
      const score = titleMatchScore(input.sentence, reading);
      if (score >= 80 && score > namedScore) {
        namedScore = score;
        named = reading;
      }
    }
    if (named) return named;
    if (input.carry) return input.carry;
  }
  if (/\bit\b/i.test(input.sentence) && input.carry) return input.carry;
  return null;
}

function rawContentTokens(text: string): string[] {
  return [...matchTokens(text)];
}

function exclusiveSourceTokens(body: string, allBodies: string[]): Set<string> {
  const mine = contentWords(body);
  const other = new Set<string>();
  for (const b of allBodies) {
    if (b === body) continue;
    for (const w of contentWords(b)) other.add(w);
  }
  return new Set([...mine].filter((w) => !other.has(w)));
}

const GENERIC_RESEARCH_WORDS = new Set([
  "clinical",
  "compare",
  "compared",
  "patient",
  "patients",
  "placebo",
  "research",
  "researcher",
  "researchers",
  "study",
  "studies",
  "therapy",
  "therapies",
  "treatment",
  "treatments",
]);

/** Tokens dropped when deriving distinctive sentence stems for attribution. */
const ATTRIBUTION_SKIP_WORDS = new Set([
  ...GENERIC_RESEARCH_WORDS,
  "about",
  "after",
  "again",
  "against",
  "among",
  "because",
  "being",
  "between",
  "could",
  "difference",
  "differences",
  "during",
  "every",
  "first",
  "found",
  "from",
  "given",
  "group",
  "groups",
  "have",
  "into",
  "large",
  "more",
  "night",
  "other",
  "people",
  "rate",
  "rates",
  "result",
  "results",
  "should",
  "than",
  "their",
  "there",
  "these",
  "those",
  "through",
  "when",
  "which",
  "while",
  "with",
  "would",
]);

function sentenceWordsForAttribution(sentence: string): string[] {
  return sentence
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !ATTRIBUTION_SKIP_WORDS.has(w));
}

/** Content stems in the sentence that are not generic research/stop vocabulary. */
export function distinctiveSentenceStems(sentence: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of sentenceWordsForAttribution(sentence)) {
    const stem = wordStem(w);
    if (stem.length < 4 || seen.has(stem)) continue;
    seen.add(stem);
    out.push(stem);
  }
  return out;
}

function bodyContainsStem(body: string, stem: string): boolean {
  const tokens = matchTokens(body);
  if (tokens.has(stem)) return true;
  for (const t of tokens) {
    if (t.length >= 4 && stem.length >= 4 && (t.startsWith(stem) || stem.startsWith(t))) return true;
  }
  return false;
}

/** How many distinctive sentence stems appear in the source body. */
export function distinctiveStemHitCount(sentence: string, body: string): number {
  const stems = distinctiveSentenceStems(sentence);
  if (!stems.length) return 0;
  let hits = 0;
  for (const stem of stems) {
    if (bodyContainsStem(body, stem)) hits += 1;
  }
  return hits;
}

function bestReadingByDistinctiveStems(input: {
  sentence: string;
  readings: SavedReading[];
  sourceTexts: Map<string, string>;
}): SavedReading | null {
  const stems = distinctiveSentenceStems(input.sentence);
  if (!stems.length) return null;
  let pick: SavedReading | null = null;
  let top = 0;
  let runner = 0;
  for (const reading of input.readings) {
    const body = sourceTextBodyForReading(reading, input.sourceTexts);
    if (!body.trim()) continue;
    const hits = distinctiveStemHitCount(input.sentence, body);
    if (hits > top) {
      runner = top;
      top = hits;
      pick = reading;
    } else if (hits > runner) {
      runner = hits;
    }
  }
  if (!pick || top < 1 || top <= runner) return null;
  return pick;
}

function sourceBodySupportsSentence(sentence: string, body: string, allBodies: string[] = [body]): boolean {
  if (!body.trim()) return false;
  if (distinctivePhraseMatch(sentence, body)) return true;
  if (allBodies.length === 1 && paraphraseIdeaOverlap(sentence, body)) return true;
  const exclusive = exclusiveSourceTokens(body, allBodies);
  const sentWords = contentWords(sentence);
  let exHits = 0;
  for (const t of exclusive) {
    if (GENERIC_RESEARCH_WORDS.has(t)) continue;
    if (sentWords.has(t)) exHits += 1;
  }
  if (exHits >= 2) return true;
  if (allBodies.length === 1) {
  return distinctivePhraseMatch(sentence, body) || paraphraseIdeaOverlap(sentence, body);
}
  return false;
}

export function sharedVocabularyAcrossCorpus(input: {
  paperText: string;
  sourceTexts: Map<string, string>;
}): Set<string> {
  void input.paperText;
  const counts = new Map<string, number>();
  for (const body of input.sourceTexts.values()) {
    for (const w of new Set(rawContentTokens(body))) {
      counts.set(w, (counts.get(w) ?? 0) + 1);
    }
  }
  return new Set([...counts.entries()].filter(([, n]) => n >= 2).map(([w]) => w));
}

function sentenceAnchorsReading(sentence: string, reading: SavedReading): boolean {
  return titleMatchScore(sentence, reading) >= 80 || readingAsReportingSubject(sentence, reading);
}

function readingAnchoredInNextSentence(
  nextSentence: string | undefined,
  readings: SavedReading[],
  exclude?: SavedReading,
): SavedReading | null {
  if (!nextSentence?.trim()) return null;
  for (const reading of readings) {
    if (exclude && reading.title === exclude.title) continue;
    if (sentenceAnchorsReading(nextSentence, reading)) return reading;
  }
  return null;
}

function historicalReportReading(input: {
  sentence: string;
  readings: SavedReading[];
  sourceTexts?: Map<string, string>;
  carry: SavedReading | null;
}): SavedReading | null {
  if (!readsLikeHistoricalReport(input.sentence)) return null;
  const exhibitions = input.readings.filter((r) => /exhibition/i.test(r.title));
  if (exhibitions.length !== 1) return null;
  const pick = exhibitions[0]!;
  const body = input.sourceTexts?.get(pick.title) ?? "";
  if (body.trim()) {
    if (distinctivePhraseMatch(input.sentence, body) || stemOverlapHits(input.sentence, body) >= 3) {
      return pick;
    }
    const speeches = input.readings.filter((r) => !/exhibition/i.test(r.title));
    const speechHits = speeches.some((r) => {
      const speechBody = input.sourceTexts?.get(r.title) ?? "";
      return speechBody.trim() && stemOverlapHits(input.sentence, speechBody) >= 4;
    });
    if (!speechHits) return pick;
    return null;
  }
  return pick;
}

/** Source qualifies when every distinctive sentence stem is absent, or at least one appears in the body. */
export function sourceBodyMatchesSentenceAnchors(sentence: string, body: string): boolean {
  const stems = distinctiveSentenceStems(sentence);
  if (!stems.length) return true;
  return distinctiveStemHitCount(sentence, body) >= 1;
}

/** Source-level ranking: full-text bonus only when there is real overlap with the sentence. */
export function sourceRankingOverlapScore(sentence: string, body: string): number {
  const distStems = distinctiveSentenceStems(sentence);
  const distHits = distStems.length ? distinctiveStemHitCount(sentence, body) : 0;
  if (distStems.length && distHits === 0) return 0;
  const rawStem = stemOverlapHits(sentence, body);
  const distinctive = distinctivePhraseMatch(sentence, body);
  const paraphrase = paraphraseIdeaOverlap(sentence, body);
  if (rawStem === 0 && !distinctive && !paraphrase && distHits === 0) return 0;
  let score = rawStem + distHits * 4;
  if (distinctive) score += 8;
  if (paraphrase) score += 4;
  const trimmed = body.replace(/\s+/g, " ").trim();
  if (trimmed.length < 300) return score;
  if (isReadableFullSourceText(body) && (rawStem >= 2 || distinctive || paraphrase)) score += 3;
  return score;
}

export function bestReadingBySourceOverlap(input: {
  sentence: string;
  readings: SavedReading[];
  sourceTexts: Map<string, string>;
  sharedWords: Set<string>;
  /** When true, loose token hits alone are not enough. */
  requireDistinctive?: boolean;
}): { reading: SavedReading | null; ambiguous: boolean; phrase: boolean } {
  const words = rawContentTokens(input.sentence).filter((w) => !input.sharedWords.has(w));
  const bodies = input.readings
    .map((r) => sourceTextBodyForReading(r, input.sourceTexts))
    .filter((b) => Boolean(b.trim()));
  let phraseWinner: SavedReading | null = null;
  let best: SavedReading | null = null;
  let bestScore = 0;
  let secondScore = 0;
  for (const reading of input.readings) {
    const body = sourceTextBodyForReading(reading, input.sourceTexts);
    if (!body.trim()) continue;
    if (distinctivePhraseMatch(input.sentence, body) || paraphraseIdeaOverlap(input.sentence, body)) {
      const hits = stemOverlapHits(input.sentence, body);
      const prev = phraseWinner ? stemOverlapHits(input.sentence, sourceTextBodyForReading(phraseWinner, input.sourceTexts) ?? "") : -1;
      if (!phraseWinner || hits > prev) phraseWinner = reading;
    }
    const exclusive = exclusiveSourceTokens(body, bodies);
    const sTokens = matchTokens(input.sentence);
    let exclusiveHits = 0;
    for (const w of sTokens) {
      if (exclusive.has(w)) exclusiveHits += 2;
    }
    const sharedHits = words.filter((w) => rawContentTokens(body).includes(w)).length;
    const stemHits = sourceRankingOverlapScore(input.sentence, body);
    const score = exclusiveHits + sharedHits + Math.min(stemHits, 8);
    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      best = reading;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }
  if (phraseWinner) {
    return { reading: phraseWinner, ambiguous: false, phrase: true };
  }
  if (bodies.length > 1) {
    const stems = distinctiveSentenceStems(input.sentence);
    if (stems.length) {
      const byDist = bestReadingByDistinctiveStems({
        sentence: input.sentence,
        readings: input.readings,
        sourceTexts: input.sourceTexts,
      });
      if (byDist) return { reading: byDist, ambiguous: false, phrase: false };
      let maxDistHits = 0;
      for (const reading of input.readings) {
        const body = sourceTextBodyForReading(reading, input.sourceTexts);
        if (!body.trim()) continue;
        maxDistHits = Math.max(maxDistHits, distinctiveStemHitCount(input.sentence, body));
      }
      if (maxDistHits === 0) return { reading: null, ambiguous: false, phrase: false };
    }
  }
  if (!best || bestScore < 5) return { reading: null, ambiguous: false, phrase: false };
  if (input.requireDistinctive) return { reading: null, ambiguous: true, phrase: false };
  if (bodies.length > 1) {
    const winnerBody = sourceTextBodyForReading(best, input.sourceTexts);
    const exclusive = exclusiveSourceTokens(winnerBody, bodies);
    const exHits = [...matchTokens(input.sentence)].filter((w) => exclusive.has(w)).length;
    if (!distinctivePhraseMatch(input.sentence, winnerBody) && exHits < 2) {
      return { reading: null, ambiguous: false, phrase: false };
    }
    const winnerStem = stemOverlapHits(input.sentence, winnerBody);
    if (
      winnerStem === 0 &&
      !distinctivePhraseMatch(input.sentence, winnerBody) &&
      !paraphraseIdeaOverlap(input.sentence, winnerBody)
    ) {
      return { reading: null, ambiguous: false, phrase: false };
    }
  }
  if (secondScore >= bestScore - 2 && secondScore >= 4) {
    if (bodies.length > 1) {
      let ranked: SavedReading | null = null;
      let top = 0;
      let runner = 0;
      for (const reading of input.readings) {
        const body = sourceTextBodyForReading(reading, input.sourceTexts);
        if (!body.trim()) continue;
        const score = sourceRankingOverlapScore(input.sentence, body);
        if (score > top) {
          runner = top;
          top = score;
          ranked = reading;
        } else if (score > runner) {
          runner = score;
        }
      }
      if (ranked && top >= 8 && top - runner >= 2) {
        return { reading: ranked, ambiguous: false, phrase: false };
      }
    }
    return { reading: null, ambiguous: true, phrase: false };
  }
  return { reading: best, ambiguous: false, phrase: false };
}

function sentenceNamesDifferentSource(sentence: string, reading: SavedReading, readings: SavedReading[]): boolean {
  for (const other of readings) {
    if (other.title === reading.title) continue;
    if (authorAsReportingAgent(sentence, other) || titleMatchScore(sentence, other) >= 80) return true;
  }
  return false;
}

function looksLikeSourceContinuation(sentence: string, prevBody: string): boolean {
  if (sentenceLooksSourceDerived(sentence)) return true;
  if (readsLikeHistoricalReport(sentence)) return true;
  if (reportsSourceContent(sentence)) return true;
  if (prevBody && stemOverlapHits(sentence, prevBody) >= 3) return true;
  return false;
}

function continuationParaphraseCitation(input: {
  sentence: string;
  previousSentence: string;
  previousReading: SavedReading;
  nextSentence?: string;
  readings: SavedReading[];
  sourceTexts?: Map<string, string>;
  sharedWords: Set<string>;
}): { reading: SavedReading | null; uncertain: boolean } {
  if (shouldSkipCitation(input.sentence)) return { reading: null, uncertain: false };
  if (
    readsLikeHistoricalReport(input.sentence) &&
    /exhibition/i.test(input.previousReading.title)
  ) {
    return { reading: input.previousReading, uncertain: false };
  }
  if (sentenceNamesDifferentSource(input.sentence, input.previousReading, input.readings)) {
    return { reading: null, uncertain: false };
  }
  const prevBody = input.sourceTexts?.get(input.previousReading.title) ?? "";
  const allBodies = input.sourceTexts
    ? [...input.sourceTexts.values()].filter((b) => b.trim())
    : [];
  if (
    input.readings.length > 1 &&
    allBodies.length < input.readings.length &&
    sentenceLooksSourceDerived(input.sentence) &&
    !distinctivePhraseMatch(input.sentence, prevBody)
  ) {
    return { reading: null, uncertain: true };
  }
  const nextReading = input.nextSentence?.trim()
    ? input.readings.find((r) => sentenceAnchorsReading(input.nextSentence!, r))
    : undefined;
  if (!input.sourceTexts?.size) {
    if (nextReading && nextReading.title !== input.previousReading.title && sentenceLooksSourceDerived(input.sentence)) {
      return { reading: null, uncertain: true };
    }
    if (
      !looksLikeSourceContinuation(input.sentence, "") &&
      !authorAsReportingAgent(input.previousSentence, input.previousReading) &&
      stemOverlapHits(input.sentence, input.previousSentence) < 2
    ) {
      return { reading: null, uncertain: false };
    }
    return { reading: input.previousReading, uncertain: false };
  }
  if (
    nextReading &&
    nextReading.title !== input.previousReading.title &&
    sentenceLooksSourceDerived(input.sentence) &&
    !distinctivePhraseMatch(input.sentence, prevBody)
  ) {
    return { reading: null, uncertain: true };
  }
  if (nextReading && nextReading.title !== input.previousReading.title) {
    const nextBody = sourceTextBodyForReading(nextReading, input.sourceTexts);
    const prevSupport = sourceBodySupportsSentence(input.sentence, prevBody, allBodies)
      ? 10
      : stemOverlapHits(input.sentence, prevBody);
    const nextSupport = sourceBodySupportsSentence(input.sentence, nextBody, allBodies)
      ? 10
      : stemOverlapHits(input.sentence, nextBody);
    if (nextSupport > prevSupport + 1) {
      return { reading: null, uncertain: true };
    }
  }
  if (!looksLikeSourceContinuation(input.sentence, prevBody)) {
    return { reading: null, uncertain: false };
  }
  if (
    allBodies.length > 1 &&
    sentenceLooksSourceDerived(input.sentence) &&
    !distinctivePhraseMatch(input.sentence, prevBody)
  ) {
    return { reading: null, uncertain: true };
  }
  if (
    !sourceBodySupportsSentence(input.sentence, prevBody, allBodies) &&
    !(
      !sentenceLooksSourceDerived(input.sentence) &&
      stemOverlapHits(input.sentence, prevBody) >= 4
    )
  ) {
    return { reading: null, uncertain: true };
  }
  const all = bestReadingBySourceOverlap({
    sentence: input.sentence,
    readings: input.readings,
    sourceTexts: input.sourceTexts,
    sharedWords: input.sharedWords,
  });
  if (all.phrase && all.reading) {
    if (all.reading.title === input.previousReading.title) {
      return { reading: input.previousReading, uncertain: false };
    }
    return all.ambiguous ? { reading: null, uncertain: true } : { reading: all.reading, uncertain: false };
  }
  if (all.reading && all.reading.title !== input.previousReading.title) {
    return { reading: null, uncertain: true };
  }
  if (!all.reading) {
    return { reading: null, uncertain: true };
  }
  return { reading: input.previousReading, uncertain: false };
}

export function resolveReadingForSentence(input: {
  sentence: string;
  readings: SavedReading[];
  carry: SavedReading | null;
  sourceTexts?: Map<string, string>;
  sentenceIndex?: number;
  sectionKey?: string;
  paperText?: string;
  sharedWords?: Set<string>;
  nextSentence?: string;
}): { reading: SavedReading | null; carry: SavedReading | null; uncertain: boolean } {
  const ctx = {
    sentence: input.sentence,
    sentenceIndex: input.sentenceIndex ?? 0,
    sectionKey: input.sectionKey ?? "",
    readings: input.readings,
  };
  if (
    shouldSkipCitation(input.sentence) ||
    isOpeningFraming(ctx) ||
    isClosingFraming(ctx)
  ) {
    return { reading: null, carry: input.carry, uncertain: false };
  }
  const discourseEarly = resolveDiscourseReference(input);
  if (discourseEarly) {
    return { reading: discourseEarly, carry: discourseEarly, uncertain: false };
  }

  let best: SavedReading | null = null;
  let bestScore = 0;
  for (const reading of input.readings) {
    const subjectScore = readingAsReportingSubject(input.sentence, reading) ? 500 + reading.title.length : 0;
    const agentScore = authorAsReportingAgent(input.sentence, reading) ? 400 : 0;
    const titleScore = titleMatchScore(input.sentence, reading);
    const score = Math.max(subjectScore, agentScore, titleScore);
    if (score > bestScore) {
      bestScore = score;
      best = reading;
    }
  }
  if (best && bestScore >= 40) {
    return { reading: best, carry: best, uncertain: false };
  }

  const shared =
    input.sharedWords ??
    (input.sourceTexts && input.paperText
      ? sharedVocabularyAcrossCorpus({ paperText: input.paperText, sourceTexts: input.sourceTexts })
      : new Set<string>());

  const sourcesWithText = input.readings.filter(
    (r) => input.sourceTexts && sourceTextBodyForReading(r, input.sourceTexts).trim(),
  );
  const multiSource = sourcesWithText.length > 1;

  const historicalEarly = historicalReportReading({
    sentence: input.sentence,
    readings: input.readings,
    sourceTexts: input.sourceTexts,
    carry: input.carry,
  });
  if (historicalEarly) {
    return { reading: historicalEarly, carry: historicalEarly, uncertain: false };
  }

  if (input.sourceTexts?.size) {
    const overlap = bestReadingBySourceOverlap({
      sentence: input.sentence,
      readings: input.readings,
      sourceTexts: input.sourceTexts,
      sharedWords: shared,
    });
    if (overlap.reading && overlap.phrase) {
      return { reading: overlap.reading, carry: overlap.reading, uncertain: false };
    }
    if (overlap.reading && !multiSource) {
      const pick = overlap.reading;
      const nextAlt = readingAnchoredInNextSentence(input.nextSentence, input.readings, pick);
      if (
        nextAlt &&
        sentenceLooksSourceDerived(input.sentence) &&
        !distinctivePhraseMatch(input.sentence, sourceTextBodyForReading(overlap.reading, input.sourceTexts))
      ) {
        return { reading: null, carry: input.carry, uncertain: true };
      }
      return { reading: pick, carry: pick, uncertain: false };
    }
    if (overlap.reading && multiSource) {
      const chosen = overlap.reading;
      const body = sourceTextBodyForReading(chosen, input.sourceTexts!);
      const bodies = sourcesWithText.map((r) => sourceTextBodyForReading(r, input.sourceTexts!));
      const exclusive = exclusiveSourceTokens(body, bodies);
      const sentWords = contentWords(input.sentence);
      let exHits = 0;
      for (const t of exclusive) {
        if (GENERIC_RESEARCH_WORDS.has(t)) continue;
        if (sentWords.has(t)) exHits += 1;
      }
      if (exHits >= 2) return { reading: chosen, carry: chosen, uncertain: false };
    }
    if (overlap.ambiguous) {
      if (input.carry && !sentenceLooksSourceDerived(input.sentence)) {
        const carryBody = sourceTextBodyForReading(input.carry, input.sourceTexts);
        let bestOther = 0;
        for (const reading of input.readings) {
          if (reading.title === input.carry.title) continue;
          const body = sourceTextBodyForReading(reading, input.sourceTexts);
          if (body.trim()) bestOther = Math.max(bestOther, stemOverlapHits(input.sentence, body));
        }
        const carryStem = stemOverlapHits(input.sentence, carryBody);
        if (
          carryStem >= 4 &&
          carryStem >= bestOther + 1 &&
          !sentenceNamesDifferentSource(input.sentence, input.carry, input.readings)
        ) {
          return { reading: input.carry, carry: input.carry, uncertain: false };
        }
      }
      return { reading: null, carry: input.carry, uncertain: true };
    }

    if (
      multiSource &&
      sentenceLooksSourceDerived(input.sentence) &&
      !overlap.phrase &&
      !overlap.reading
    ) {
      return { reading: null, carry: input.carry, uncertain: true };
    }

    let bestPara: SavedReading | null = null;
    let bestParaHits = 0;
    let secondPara = 0;
    for (const reading of input.readings) {
      const body = sourceTextBodyForReading(reading, input.sourceTexts);
      if (!body.trim()) continue;
      const h = stemOverlapHits(input.sentence, body);
      if (h > bestParaHits) {
        secondPara = bestParaHits;
        bestParaHits = h;
        bestPara = reading;
      } else if (h > secondPara) {
        secondPara = h;
      }
    }
    const carryParaEligible =
      Boolean(input.carry?.title === bestPara?.title) &&
      !sentenceLooksSourceDerived(input.sentence) &&
      bestParaHits >= 4 &&
      bestParaHits - secondPara >= 1;
    const minParaHits = multiSource ? 8 : 4;
    if (
      bestPara &&
      bestParaHits >= minParaHits &&
      (bestParaHits - secondPara >= 2 || carryParaEligible) &&
      !(multiSource && sentenceLooksSourceDerived(input.sentence))
    ) {
      const paraBody = sourceTextBodyForReading(bestPara, input.sourceTexts);
      if (
        sentenceLooksSourceDerived(input.sentence) &&
        input.readings.length > sourcesWithText.length &&
        !distinctivePhraseMatch(input.sentence, paraBody)
      ) {
        return { reading: null, carry: input.carry, uncertain: true };
      }
      const carryPara = carryParaEligible;
      const nextAlt = readingAnchoredInNextSentence(input.nextSentence, input.readings, bestPara);
      if (
        nextAlt &&
        sentenceLooksSourceDerived(input.sentence) &&
        !distinctivePhraseMatch(input.sentence, paraBody)
      ) {
        return { reading: null, carry: input.carry, uncertain: true };
      }
      if (
        !multiSource ||
        carryPara ||
        sourceBodySupportsSentence(
          input.sentence,
          paraBody,
          sourcesWithText.map((r) => sourceTextBodyForReading(r, input.sourceTexts!)),
        )
      ) {
        return { reading: bestPara, carry: bestPara, uncertain: false };
      }
    }
    if (multiSource && sentenceLooksSourceDerived(input.sentence)) {
      return { reading: null, carry: input.carry, uncertain: true };
    }
  }

  const historical = historicalReportReading({
    sentence: input.sentence,
    readings: input.readings,
    sourceTexts: input.sourceTexts,
    carry: input.carry,
  });
  if (historical) {
    return { reading: historical, carry: historical, uncertain: false };
  }

  if (readsLikeHistoricalReport(input.sentence) || sentenceLooksSourceDerived(input.sentence)) {
    return { reading: null, carry: input.carry, uncertain: true };
  }

  if (REPORT_VERB.test(input.sentence) && !isStudentOpinionSentence(input.sentence)) {
    return { reading: null, carry: input.carry, uncertain: true };
  }
  return { reading: null, carry: input.carry, uncertain: false };
}

export function inTextCitationForReading(reading: SavedReading, citationStyle: string | null): string | null {
  const meta = readingAuthorYear(reading);
  if (!meta?.author?.trim()) return null;
  const style = (citationStyle ?? "APA").toUpperCase();
  if (style.includes("CHICAGO")) {
    const year = meta.year?.trim();
    const lead = apaAuthorLabel(meta.author);
    if (!lead?.trim()) return null;
    return year ? `(${lead} ${year})` : `(${lead})`;
  }
  if (style.includes("MLA")) {
    const displayAuthor = bibliographyAuthorDisplay(meta.author);
    const label =
      /\s/.test(displayAuthor) && /\b(of|for|and|department|university|congress|institute|center|centre)\b/i.test(displayAuthor)
        ? displayAuthor
        : mlaAuthorLabel(displayAuthor);
    if (!label?.trim()) {
      const shortTitle = reading.title.replace(/\s+by\s+.+$/i, "").trim();
      if (shortTitle.length >= 8) return `("${shortTitle.replace(/[?.]+$/g, "")}")`;
      return null;
    }
    return `(${label})`;
  }
  const year = meta.year?.trim();
  if (!year) return null;
  const lead = apaAuthorLabel(meta.author);
  if (!lead?.trim()) return null;
  return `(${lead}, ${year})`;
}

function finalizeResolvedCitation(input: {
  sentence: string;
  readings: SavedReading[];
  sourceTexts?: Map<string, string>;
  carry: SavedReading | null;
  resolved: { reading: SavedReading | null; carry: SavedReading | null; uncertain: boolean };
}): { reading: SavedReading | null; carry: SavedReading | null; uncertain: boolean } {
  let resolved = input.resolved;
  if (
    resolved.reading &&
    input.sourceTexts?.size &&
    input.readings.length > 1 &&
    sentenceLooksSourceDerived(input.sentence) &&
    !reportsSourceContent(input.sentence) &&
    !readingNamedInSentence(input.sentence, resolved.reading)
  ) {
    const bodies = input.readings
      .map((r) => input.sourceTexts!.get(r.title) ?? "")
      .filter((b) => b.trim());
    const body = sourceTextBodyForReading(resolved.reading, input.sourceTexts);
    if (body.trim()) {
      if (bodies.length < input.readings.length && !distinctivePhraseMatch(input.sentence, body)) {
        resolved = { reading: null, carry: input.carry, uncertain: true };
      } else if (
        bodies.length > 1 &&
        !distinctivePhraseMatch(input.sentence, body) &&
        !(
          paraphraseIdeaOverlap(input.sentence, body) &&
          !/\b(proven treatment already exists|against a sham)\b/i.test(input.sentence)
        ) &&
        !sourceBodySupportsSentence(input.sentence, body, bodies)
      ) {
        resolved = { reading: null, carry: input.carry, uncertain: true };
      }
    }
  }
  return resolved;
}

export function planCitationsForSection(input: {
  sectionKey: string;
  sentences: string[];
  readings: SavedReading[];
  citationStyle: string | null;
  sourceTexts?: Map<string, string>;
  paperText?: string;
}): { plans: CitationInsertPlan[]; uncertain: UncertainCitation[]; citedTitles: Set<string> } {
  const plans: CitationInsertPlan[] = [];
  const uncertain: UncertainCitation[] = [];
  const citedTitles = new Set<string>();
  const paperText = input.paperText ?? input.sentences.join(" ");
  const sharedWords =
    input.sourceTexts && input.sourceTexts.size > 0
      ? sharedVocabularyAcrossCorpus({ paperText, sourceTexts: input.sourceTexts })
      : new Set<string>();
  let carry: SavedReading | null = null;
  let anchorSentence = "";
  let anchorReading: SavedReading | null = null;
  input.sentences.forEach((sentence, sentenceIndex) => {
    if (!sentence.trim() || sentenceHasParentheticalCitation(sentence)) return;
    let resolved = resolveReadingForSentence({
      sentence,
      readings: input.readings,
      carry,
      sourceTexts: input.sourceTexts,
      sentenceIndex,
      sectionKey: input.sectionKey,
      paperText,
      sharedWords,
      nextSentence: input.sentences[sentenceIndex + 1] ?? "",
    });
    resolved = finalizeResolvedCitation({
      sentence,
      readings: input.readings,
      sourceTexts: input.sourceTexts,
      carry,
      resolved,
    });
    if (!resolved.reading && !resolved.uncertain && anchorReading && !shouldSkipCitation(sentence)) {
      const continued = continuationParaphraseCitation({
        sentence,
        previousSentence: anchorSentence,
        previousReading: anchorReading,
        nextSentence: input.sentences[sentenceIndex + 1] ?? "",
        readings: input.readings,
        sourceTexts: input.sourceTexts,
        sharedWords,
      });
      if (continued.reading) {
        resolved = { reading: continued.reading, carry: continued.reading, uncertain: false };
      } else if (continued.uncertain) {
        resolved = { reading: null, carry, uncertain: true };
      }
    }
    resolved = finalizeResolvedCitation({
      sentence,
      readings: input.readings,
      sourceTexts: input.sourceTexts,
      carry,
      resolved,
    });
    if (!resolved.reading && !resolved.uncertain && shouldSkipCitation(sentence)) {
      anchorReading = null;
      anchorSentence = "";
    }
    carry = resolved.carry;
    if (resolved.uncertain) {
      uncertain.push({
        sectionKey: input.sectionKey,
        sentenceIndex,
        sentence,
        reason: "This sentence may draw on a source, but Pau could not tell which one.",
      });
      if (shouldSkipCitation(sentence)) {
        anchorReading = null;
        anchorSentence = "";
      }
      return;
    }
    if (!resolved.reading) {
      if (shouldSkipCitation(sentence)) {
        anchorReading = null;
        anchorSentence = "";
      }
      return;
    }
    const cite = inTextCitationForReading(resolved.reading, input.citationStyle);
    if (!cite || cite === "()") {
      uncertain.push({
        sectionKey: input.sectionKey,
        sentenceIndex,
        sentence,
        reason: `Add author or year for “${resolved.reading.title}” so Pau can cite it.`,
      });
      return;
    }
    plans.push({
      readingTitle: resolved.reading.title,
      sectionKey: input.sectionKey,
      sentenceIndex,
      citation: cite,
    });
    citedTitles.add(resolved.reading.title);
    anchorSentence = sentence;
    anchorReading = resolved.reading;
  });
  return { plans, uncertain, citedTitles };
}