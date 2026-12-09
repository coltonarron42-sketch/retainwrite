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

const OPINION =
  /^\s*(I think|I believe|Personally|In my (?:view|opinion)|My (?:view|take)|For me,|I feel)/i;

export function isStudentOpinionSentence(sentence: string): boolean {
  return OPINION.test(sentence.trim());
}

function authorMentionedInSentence(sentence: string, reading: SavedReading): boolean {
  const meta = readingAuthorYear(reading);
  if (!meta?.author) return false;
  const labels = [mlaAuthorLabel(meta.author), apaAuthorLabel(meta.author), ...meta.author.split(/\s+/)];
  const lower = sentence.toLowerCase();
  return labels.some((label) => label.length > 2 && lower.includes(label.toLowerCase()));
}

function shortenedTitleInSentence(sentence: string, reading: SavedReading): boolean {
  const title = reading.title.replace(/\s+by\s+.+$/i, "").trim();
  if (title.length < 8) return false;
  const words = title.split(/\s+/).filter((w) => w.length > 3);
  if (words.length < 2) return readingNamedInSentence(sentence, reading);
  const lower = sentence.toLowerCase();
  const hits = words.filter((w) => lower.includes(w.toLowerCase())).length;
  return hits >= Math.min(3, words.length);
}

export function resolveReadingForSentence(input: {
  sentence: string;
  readings: SavedReading[];
  carry: SavedReading | null;
}): { reading: SavedReading | null; carry: SavedReading | null; uncertain: boolean } {
  for (const reading of input.readings) {
    if (readingNamedInSentence(input.sentence, reading)) {
      return { reading, carry: reading, uncertain: false };
    }
  }
  for (const reading of input.readings) {
    if (authorMentionedInSentence(input.sentence, reading)) {
      return { reading, carry: reading, uncertain: false };
    }
  }
  for (const reading of input.readings) {
    if (shortenedTitleInSentence(input.sentence, reading)) {
      return { reading, carry: reading, uncertain: false };
    }
  }
  if (input.carry && !isStudentOpinionSentence(input.sentence)) {
    const namesOther = input.readings.some(
      (r) => r !== input.carry && (readingNamedInSentence(input.sentence, r) || authorMentionedInSentence(input.sentence, r)),
    );
    const claimish =
      /\b(says|said|argues|writes|wrote|points out|claims|shows|notes|according|found|reported|explains|states)\b/i.test(
        input.sentence,
      ) || /\b(should|must|need|requires|means|because|therefore|thus)\b/i.test(input.sentence);
    if (!namesOther && (claimish || input.sentence.trim().length >= 24)) {
      return { reading: input.carry, carry: input.carry, uncertain: false };
    }
  }
  if (
    /\b(says|said|argues|writes|points out|found|reported|states)\b/i.test(input.sentence) &&
    !isStudentOpinionSentence(input.sentence)
  ) {
    return { reading: null, carry: input.carry, uncertain: true };
  }
  return { reading: null, carry: input.carry, uncertain: false };
}

export function inTextCitationForReading(reading: SavedReading, citationStyle: string | null): string | null {
  const meta = readingAuthorYear(reading);
  if (!meta?.author) return null;
  const style = (citationStyle ?? "APA").toUpperCase();
  if (style.includes("MLA")) {
    const org = /library of congress|national|institute|association/i.test(meta.author);
    if (org || meta.author.split(/\s+/).length > 4) {
      const shortTitle = reading.title.replace(/\s+by\s+.+$/i, "").trim();
      if (shortTitle.length >= 8) return `("${shortTitle.replace(/[?.]+$/g, "")}")`;
    }
    return `(${mlaAuthorLabel(meta.author)})`;
  }
  const year = meta.year;
  if (!year) return null;
  return `(${apaAuthorLabel(meta.author)}, ${year})`;
}

export function planCitationsForSection(input: {
  sectionKey: string;
  sentences: string[];
  readings: SavedReading[];
  citationStyle: string | null;
}): { plans: CitationInsertPlan[]; uncertain: UncertainCitation[]; citedTitles: Set<string> } {
  const plans: CitationInsertPlan[] = [];
  const uncertain: UncertainCitation[] = [];
  const citedTitles = new Set<string>();
  let carry: SavedReading | null = null;
  input.sentences.forEach((sentence, sentenceIndex) => {
    if (!sentence.trim() || isStudentOpinionSentence(sentence) || sentenceHasParentheticalCitation(sentence)) return;
    const resolved = resolveReadingForSentence({ sentence, readings: input.readings, carry });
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
    if (!cite) {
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
  });
  return { plans, uncertain, citedTitles };
}