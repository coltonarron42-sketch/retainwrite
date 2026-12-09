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
  /\b(says|said|argues|argued|writes|wrote|points out|pointed out|claims|claimed|shows|showed|notes|noted|according to|found|reported|explains|explained|states|stated|asks|asked|tells|told|ends with|ended with)\b/i;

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

function authorAsReportingAgent(sentence: string, reading: SavedReading): boolean {
  const meta = readingAuthorYear(reading);
  if (!meta?.author) return false;
  const labels = [mlaAuthorLabel(meta.author), apaAuthorLabel(meta.author), ...meta.author.split(/\s+/).filter((w) => w.length > 2)];
  const lower = sentence.toLowerCase();
  for (const token of labels) {
    if (token.length < 3) continue;
    const re = new RegExp(
      `\\b${escapeRe(token)}\\s+(writes|wrote|says|said|argues|argued|asks|asked|notes|noted|points out|explains|states)\\b`,
      "i",
    );
    if (re.test(sentence)) return true;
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

function rawContentTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 4);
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

export function bestReadingBySourceOverlap(input: {
  sentence: string;
  readings: SavedReading[];
  sourceTexts: Map<string, string>;
  sharedWords: Set<string>;
}): { reading: SavedReading | null; ambiguous: boolean } {
  const words = rawContentTokens(input.sentence).filter((w) => !input.sharedWords.has(w));
  if (words.length < 2) return { reading: null, ambiguous: false };
  let best: SavedReading | null = null;
  let bestHits = 0;
  let secondHits = 0;
  for (const reading of input.readings) {
    const body = input.sourceTexts.get(reading.title);
    if (!body) continue;
    if (distinctivePhraseMatch(input.sentence, body)) return { reading, ambiguous: false };
    const srcSet = new Set(rawContentTokens(body).filter((w) => !input.sharedWords.has(w)));
    let hits = 0;
    for (const w of words) {
      if (srcSet.has(w)) hits += 1;
    }
    if (hits > bestHits) {
      secondHits = bestHits;
      bestHits = hits;
      best = reading;
    } else if (hits > secondHits) {
      secondHits = hits;
    }
  }
  if (!best || bestHits < 4) return { reading: null, ambiguous: false };
  if (secondHits >= bestHits - 1 && secondHits >= 3) return { reading: null, ambiguous: true };
  return { reading: best, ambiguous: false };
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

  if (input.sourceTexts?.size) {
    const overlap = bestReadingBySourceOverlap({
      sentence: input.sentence,
      readings: input.readings,
      sourceTexts: input.sourceTexts,
      sharedWords: shared,
    });
    if (overlap.reading) return { reading: overlap.reading, carry: overlap.reading, uncertain: false };
    if (overlap.ambiguous) return { reading: null, carry: input.carry, uncertain: true };
  }

  if (sentenceLooksSourceDerived(input.sentence)) {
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
    if (
      !resolved.reading &&
      !resolved.uncertain &&
      previousReading &&
      !shouldSkipCitation(sentence) &&
      !reportsSourceContent(sentence) &&
      !sentenceLooksSourceDerived(sentence) &&
      authorAsReportingAgent(previousSentence, previousReading)
    ) {
      if (input.sourceTexts?.size) {
        const overlap = bestReadingBySourceOverlap({
          sentence,
          readings: [previousReading],
          sourceTexts: input.sourceTexts,
          sharedWords,
        });
        if (overlap.reading) {
          resolved = { reading: overlap.reading, carry: overlap.reading, uncertain: false };
        }
      } else {
        resolved = { reading: previousReading, carry: previousReading, uncertain: false };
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