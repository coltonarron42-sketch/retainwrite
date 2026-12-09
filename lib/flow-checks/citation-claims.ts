// SOP: coaching only, never generate submission text

import {
  readingNamedInSentence,
  sentenceHasParentheticalCitation,
  type SavedReading,
} from "@/lib/flow-checks/formatting";
import {
  apaAuthorLabel,
  mlaAuthorLabel,
  readingAuthorYear,
} from "@/lib/flow-checks/reading-details";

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
  return /^(Researchers|We|People|Society|Students)\b/i.test(t) && /\b(just )?(need|should|must|have to)\b/i.test(t);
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
  return /\b(should|must|because|therefore|instead|compared|effective|suggests|demonstrates|indicates|percent|increase|decrease|evidence|moral|duty|disobey|conscience)\b/i.test(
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

const AGENT_VERB =
  "(?:also\\s+)?(?:writes|wrote|says|said|argues|argued|asks|asked|notes|noted|points out|explains|states)";

function authorAsReportingAgent(sentence: string, reading: SavedReading): boolean {
  const meta = readingAuthorYear(reading);
  if (!meta?.author) return false;
  const labels = [
    mlaAuthorLabel(meta.author),
    apaAuthorLabel(meta.author),
    ...meta.author.split(/\s+/).filter((w) => w.length > 2),
  ];
  for (const token of labels) {
    if (token.length < 3) continue;
    const re = new RegExp(`\\b${escapeRe(token)}\\b(?:[,\\s]+[\\w.'-]+){0,12}\\s+${AGENT_VERB}\\b`, "i");
    if (re.test(sentence)) return true;
    const tight = new RegExp(`\\b${escapeRe(token)}\\s+${AGENT_VERB}\\b`, "i");
    if (tight.test(sentence)) return true;
  }
  return false;
}

function readingAsReportingSubject(sentence: string, reading: SavedReading): boolean {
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
    if (input.carry) return input.carry;
  }
  if (/\bit\b/i.test(input.sentence) && input.carry) return input.carry;
  return null;
}

const STOP_WORDS = new Set([
  "about",
  "after",
  "again",
  "against",
  "among",
  "because",
  "being",
  "between",
  "could",
  "during",
  "every",
  "first",
  "from",
  "have",
  "into",
  "more",
  "other",
  "people",
  "research",
  "should",
  "their",
  "there",
  "these",
  "those",
  "through",
  "treatment",
  "trial",
  "trials",
  "when",
  "which",
  "while",
  "with",
  "would",
]);

const CONCEPT_ALIASES: string[][] = [
  ["conscience", "conscientious"],
  ["government", "legislator", "state"],
  ["rules", "law", "laws", "legislator"],
  ["men", "man", "person", "people", "citizen", "citizens"],
  ["subjects", "subject", "second", "afterward", "afterwards"],
];

function rawContentTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 4 && !STOP_WORDS.has(w));
}

function conceptTokens(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4);
  const out = new Set<string>();
  for (const w of words) {
    out.add(w);
    for (const group of CONCEPT_ALIASES) {
      if (group.includes(w)) {
        for (const g of group) out.add(g);
      }
    }
  }
  return out;
}

function exclusiveSourceTokens(body: string, allBodies: string[]): Set<string> {
  const mine = new Set([...conceptTokens(body)].filter((w) => w.length >= 4));
  const other = new Set<string>();
  for (const b of allBodies) {
    if (b === body) continue;
    for (const w of conceptTokens(b)) other.add(w);
  }
  return new Set([...mine].filter((w) => !other.has(w)));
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

function distinctivePhraseMatch(sentence: string, body: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const s = norm(sentence);
  const b = norm(body);
  const words = s.split(" ").filter((w) => w.length > 2);
  for (let len = 3; len >= 3; len--) {
    for (let i = 0; i + len <= words.length; i++) {
      const phrase = words.slice(i, i + len).join(" ");
      if (phrase.length >= 14 && b.includes(phrase)) return true;
    }
  }
  return false;
}

function paraphraseConceptHits(sentence: string, body: string): number {
  const s = conceptTokens(sentence);
  const b = conceptTokens(body);
  let hits = 0;
  for (const w of s) {
    if (b.has(w)) hits += 1;
  }
  return hits;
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
    .map((r) => input.sourceTexts.get(r.title))
    .filter((b): b is string => Boolean(b));
  let phraseWinner: SavedReading | null = null;
  let best: SavedReading | null = null;
  let bestScore = 0;
  let secondScore = 0;
  for (const reading of input.readings) {
    const body = input.sourceTexts.get(reading.title);
    if (!body) continue;
    if (distinctivePhraseMatch(input.sentence, body)) {
      phraseWinner = reading;
    }
    const exclusive = exclusiveSourceTokens(body, bodies);
    const sConcepts = conceptTokens(input.sentence);
    let exclusiveHits = 0;
    for (const w of sConcepts) {
      if (exclusive.has(w)) exclusiveHits += 2;
    }
    const sharedHits = words.filter((w) => rawContentTokens(body).includes(w)).length;
    const conceptHits = paraphraseConceptHits(input.sentence, body);
    const score = exclusiveHits + sharedHits + Math.min(conceptHits, 4);
    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      best = reading;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }
  if (phraseWinner) return { reading: phraseWinner, ambiguous: false, phrase: true };
  if (!best || bestScore < 5) return { reading: null, ambiguous: false, phrase: false };
  if (input.requireDistinctive) return { reading: null, ambiguous: true, phrase: false };
  if (secondScore >= bestScore - 2 && secondScore >= 4) return { reading: null, ambiguous: true, phrase: false };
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
  if (prevBody && paraphraseConceptHits(sentence, prevBody) >= 2) return true;
  return false;
}

function continuationParaphraseCitation(input: {
  sentence: string;
  previousSentence: string;
  previousReading: SavedReading;
  readings: SavedReading[];
  sourceTexts?: Map<string, string>;
  sharedWords: Set<string>;
}): { reading: SavedReading | null; uncertain: boolean } {
  if (shouldSkipCitation(input.sentence)) return { reading: null, uncertain: false };
  if (sentenceNamesDifferentSource(input.sentence, input.previousReading, input.readings)) {
    return { reading: null, uncertain: false };
  }
  const prevBody = input.sourceTexts?.get(input.previousReading.title) ?? "";
  if (!looksLikeSourceContinuation(input.sentence, prevBody)) {
    return { reading: null, uncertain: false };
  }
  if (!input.sourceTexts?.size) {
    return { reading: input.previousReading, uncertain: false };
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
  if (prevBody && paraphraseConceptHits(input.sentence, prevBody) >= 2) {
    return { reading: input.previousReading, uncertain: false };
  }
  if (!all.reading) {
    return { reading: input.previousReading, uncertain: false };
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

  const discourse = resolveDiscourseReference(input);
  if (discourse) return { reading: discourse, carry: discourse, uncertain: false };

  const shared =
    input.sharedWords ??
    (input.sourceTexts && input.paperText
      ? sharedVocabularyAcrossCorpus({ paperText: input.paperText, sourceTexts: input.sourceTexts })
      : new Set<string>());

  const sourcesWithText = input.readings.filter((r) => input.sourceTexts?.get(r.title)?.trim());
  const multiSource = sourcesWithText.length > 1;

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
      return { reading: overlap.reading, carry: overlap.reading, uncertain: false };
    }
    if (overlap.reading && multiSource) {
      const body = input.sourceTexts.get(overlap.reading.title)!;
      const bodies = sourcesWithText.map((r) => input.sourceTexts!.get(r.title)!);
      const exclusive = exclusiveSourceTokens(body, bodies);
      const exHits = [...conceptTokens(input.sentence)].filter((w) => exclusive.has(w)).length;
      if (exHits >= 2) return { reading: overlap.reading, carry: overlap.reading, uncertain: false };
    }
    if (overlap.ambiguous) return { reading: null, carry: input.carry, uncertain: true };

    let bestPara: SavedReading | null = null;
    let bestParaHits = 0;
    let secondPara = 0;
    for (const reading of input.readings) {
      const body = input.sourceTexts.get(reading.title);
      if (!body) continue;
      const h = paraphraseConceptHits(input.sentence, body);
      if (h > bestParaHits) {
        secondPara = bestParaHits;
        bestParaHits = h;
        bestPara = reading;
      } else if (h > secondPara) {
        secondPara = h;
      }
    }
    if (bestPara && bestParaHits >= 4 && bestParaHits - secondPara >= 2) {
      return { reading: bestPara, carry: bestPara, uncertain: false };
    }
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
  if (style.includes("MLA")) {
    const org = /library of congress|national|institute|association/i.test(meta.author);
    const label = mlaAuthorLabel(meta.author);
    if (!label?.trim()) {
      const shortTitle = reading.title.replace(/\s+by\s+.+$/i, "").trim();
      if (shortTitle.length >= 8) return `("${shortTitle.replace(/[?.]+$/g, "")}")`;
      return null;
    }
    if (org || meta.author.split(/\s+/).length > 4) {
      const shortTitle = reading.title.replace(/\s+by\s+.+$/i, "").trim();
      if (shortTitle.length >= 8) return `("${shortTitle.replace(/[?.]+$/g, "")}")`;
    }
    return `(${label})`;
  }
  const year = meta.year?.trim();
  if (!year) return null;
  const lead = apaAuthorLabel(meta.author);
  if (!lead?.trim()) return null;
  return `(${lead}, ${year})`;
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
  let previousSentence = "";
  let previousReading: SavedReading | null = null;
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
    });
    if (!resolved.reading && previousReading && !shouldSkipCitation(sentence)) {
      const continued = continuationParaphraseCitation({
        sentence,
        previousSentence,
        previousReading,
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
    carry = resolved.carry;
    if (resolved.uncertain) {
      uncertain.push({
        sectionKey: input.sectionKey,
        sentenceIndex,
        sentence,
        reason: "This sentence may draw on a source, but Pau could not tell which one.",
      });
      return;
    }
    if (!resolved.reading) return;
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
    previousSentence = sentence;
    previousReading = resolved.reading;
  });
  return { plans, uncertain, citedTitles };
}