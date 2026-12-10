import {
  describeSentenceLengthVariation,
  sentenceLengthCoefficientOfVariation,
} from "@/lib/ai-checker/sentence-length-cv";
import { splitSentences, tokenizeWords } from "@/lib/style/metrics";
import { wordCount } from "@/lib/utils";

export type WritingSignalBand = "keep" | "worth_a_look" | "fix_first" | "na" | "insufficient";

export type WritingSignalId =
  | "sentence_length_variance"
  | "burstiness"
  | "vocabulary"
  | "tone_consistency"
  | "topic_sentences"
  | "personal_specifics"
  | "stock_phrases";

export type WritingSignalResult = {
  id: WritingSignalId;
  name: string;
  description: string;
  scorePercent: number;
  band: WritingSignalBand;
  bandLabel: string;
  coachingQuestion: string;
  detail: string;
};

export type WritingSignalsReport = {
  signals: WritingSignalResult[];
  sentenceLengths: number[];
  disclaimer: string;
};

const SIGNAL_ORDER: WritingSignalId[] = [
  "sentence_length_variance",
  "burstiness",
  "vocabulary",
  "tone_consistency",
  "topic_sentences",
  "personal_specifics",
  "stock_phrases",
];

const STOCK_PHRASES = [
  "in today's fast-paced world",
  "it is important to note",
  "plays a vital role",
  "in conclusion",
  "delve",
  "underscore",
  "showcase",
  "navigate the complexities",
  "a tapestry of",
  "serves as a testament",
] as const;

function bandFromScore(score: number): { band: WritingSignalBand; bandLabel: string } {
  if (score >= 70) return { band: "fix_first", bandLabel: "Worth fixing first" };
  if (score >= 40) return { band: "worth_a_look", bandLabel: "Worth a look" };
  return { band: "keep", bandLabel: "Keep" };
}

function maxFlatRun(lengths: number[], tolerance = 3): number {
  let best = 1;
  let run = 1;
  for (let i = 1; i < lengths.length; i++) {
    const window = lengths.slice(i - run, i + 1);
    const spread = Math.max(...window) - Math.min(...window);
    if (spread <= tolerance) {
      run += 1;
      best = Math.max(best, run);
    } else {
      run = 1;
    }
  }
  return best;
}

function scoreSentenceLengthVariance(lengths: number[]): { score: number; detail: string } {
  if (lengths.length < 8) return { score: 0, detail: "Not enough sentences to score this signal." };
  const cv = sentenceLengthCoefficientOfVariation(lengths);
  const flat = maxFlatRun(lengths);
  let score = 15;
  if (cv < 0.28 || flat >= 8) score = 82;
  else if (cv < 0.4 || flat >= 5) score = 55;
  else if (cv >= 0.45 && flat < 5) score = 22;
  else score = Math.round(40 + (0.4 - Math.min(cv, 0.4)) * 80);
  const detail =
    flat >= 5
      ? `${flat} sentences in a row stay within about ${3} words of each other — ${describeSentenceLengthVariation(cv)}.`
      : `How much your sentence lengths vary: ${describeSentenceLengthVariation(cv)}.`;
  return { score: Math.min(100, Math.max(0, score)), detail };
}

function scoreBurstiness(lengths: number[]): { score: number; detail: string } {
  if (lengths.length < 8) return { score: 0, detail: "Not enough sentences to score rhythm." };
  const windowMeans: number[] = [];
  for (let i = 0; i <= lengths.length - 4; i++) {
    const slice = lengths.slice(i, i + 4);
    windowMeans.push(slice.reduce((a, b) => a + b, 0) / slice.length);
  }
  const windowCv = sentenceLengthCoefficientOfVariation(windowMeans);
  let score = 20;
  if (windowCv < 0.14) score = 78;
  else if (windowCv < 0.22) score = 52;
  else if (windowCv >= 0.3) score = 25;
  else score = 42;
  const rhythm =
    windowCv < 0.18
      ? "short and long stretches repeat in a steady pattern"
      : windowCv >= 0.28
        ? "sentence groups alternate more naturally"
        : "some back-and-forth between shorter and longer stretches";
  return {
    score: Math.min(100, Math.max(0, score)),
    detail: `Rhythm across the draft: ${rhythm}. Higher strength means sentence lengths stay very even throughout.`,
  };
}

function paragraphs(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function scoreToneConsistency(text: string): { score: number; detail: string } {
  const paras = paragraphs(text);
  if (paras.length < 2) return { score: 25, detail: "Only one paragraph block — tone looks steady." };
  const scores = paras.map((p) => {
    const words = tokenizeWords(p);
    const person = words.filter((w) => ["i", "we", "you"].includes(w)).length / Math.max(1, words.length);
    const formal = words.filter((w) => ["however", "therefore", "moreover"].includes(w)).length;
    return Math.min(1, person * 2 + formal * 0.05 + 0.35);
  });
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  const sd = Math.sqrt(scores.reduce((s, n) => s + (n - mean) ** 2, 0) / scores.length);
  const gap = Math.max(...scores) - Math.min(...scores);
  let score = 24;
  if (sd >= 0.28 || gap >= 0.45) score = 76;
  else if (sd >= 0.18 || gap >= 0.3) score = 52;
  let detail: string;
  if (score >= 70) {
    detail = "Tone shifts noticeably between paragraphs — voice does not stay on one level.";
  } else if (score >= 40) {
    detail = "Some movement in tone between paragraphs, with a mix of formal and casual spots.";
  } else {
    detail = "Tone stays fairly steady from paragraph to paragraph.";
  }
  return { score, detail };
}

function scoreTopicSentences(text: string): { score: number; detail: string } {
  const paras = paragraphs(text);
  if (paras.length < 2) return { score: 20, detail: "Add body paragraphs to score openings." };
  const body = paras.slice(1, paras.length > 2 ? -1 : undefined);
  if (!body.length) return { score: 30, detail: "Body paragraphs look short — openings are hard to judge." };
  let weak = 0;
  for (const para of body) {
    const first = splitSentences(para)[0]?.toLowerCase() ?? "";
    if (
      first.length < 12 ||
      /^(this (paper|essay)|in this (section|paragraph)|it is important)/.test(first) ||
      STOCK_PHRASES.some((p) => first.includes(p))
    ) {
      weak += 1;
    }
  }
  const share = weak / body.length;
  const score = Math.round(share * 100);
  return { score, detail: `${weak} of ${body.length} body paragraphs open with a thin or generic first sentence.` };
}

function scorePersonalSpecifics(text: string): { score: number; detail: string } {
  const words = wordCount(text);
  if (words < 120) return { score: 0, detail: "Draft is too short for this signal." };
  const numerals = (text.match(/\b\d{1,4}\b/g) ?? []).length;
  const firstPerson = (text.match(/\b(I|my|we|our)\b/g) ?? []).length;
  const proper = (text.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\b/g) ?? []).length;
  const density = (numerals + Math.min(firstPerson, 6) + Math.min(proper, 6)) / (words / 250);
  let score = 70;
  if (density >= 2) score = 28;
  else if (density >= 1) score = 45;
  else score = 78;
  return {
    score,
    detail:
      density >= 1
        ? "Few concrete specifics (numbers, names, or lived moments) per 250 words."
        : "You named concrete details in several spots.",
  };
}

function scoreStockPhrases(text: string): { score: number; detail: string } {
  const lower = text.toLowerCase();
  const hits = STOCK_PHRASES.filter((phrase) => lower.includes(phrase));
  const words = wordCount(text);
  let score = 18;
  if (hits.length >= 3) score = 84;
  else if (hits.length === 2) score = 58;
  else if (hits.length === 1) score = 42;
  if (words > 500 && hits.length >= 2) score = Math.min(100, score + 8);
  return {
    score,
    detail: hits.length
      ? `Stock-style phrases spotted: ${hits.slice(0, 3).join("; ")}.`
      : "No clustered stock openers from the public list.",
  };
}

export function sentenceLengthsInDraftOrder(draftText: string): number[] {
  return splitSentences(draftText).map((sentence) => {
    const n = tokenizeWords(sentence).length;
    return n > 0 ? n : 1;
  });
}

export function computeWritingSignals(draftText: string): WritingSignalsReport {
  const trimmed = draftText.trim();
  const lengths = sentenceLengthsInDraftOrder(trimmed);
  const words = wordCount(trimmed);
  const insufficient = words < 120 || lengths.length < 8;

  const defs: Record<
    WritingSignalId,
    { name: string; description: string; coachingQuestion: string }
  > = {
    sentence_length_variance: {
      name: "Sentence-length variance",
      description: "Whether sentence lengths vary or cluster at one size — a writing rhythm signal, not proof of who wrote it.",
      coachingQuestion: "Which sentences would you split or combine if you read this aloud?",
    },
    burstiness: {
      name: "Burstiness",
      description: "Whether short and long stretches alternate across the draft.",
      coachingQuestion: "Where does this section speed up or slow down in your own thinking?",
    },
    vocabulary: {
      name: "Vocabulary vs. your writing",
      description: "Compares word choice to your own sample when you add one.",
      coachingQuestion: "Which words would you use if you explained this to a classmate?",
    },
    tone_consistency: {
      name: "Tone consistency",
      description: "Whether voice stays steady between paragraphs.",
      coachingQuestion: "Does this paragraph sound like the one before it?",
    },
    topic_sentences: {
      name: "Topic sentences",
      description: "Whether body paragraphs open with a clear point in your words.",
      coachingQuestion: "What's the one point this paragraph is making?",
    },
    personal_specifics: {
      name: "Personal specifics",
      description: "Whether the draft names details a generic essay might skip.",
      coachingQuestion: "What did you actually see, measure, or experience?",
    },
    stock_phrases: {
      name: "Stock phrases",
      description: "Stand-by transitions and phrases that could fit almost any paper.",
      coachingQuestion: "If you deleted this opener, what specific fact would you lead with?",
    },
  };

  const signals: WritingSignalResult[] = [];

  for (const id of SIGNAL_ORDER) {
    const meta = defs[id];
    if (id === "vocabulary") {
      signals.push({
        id,
        name: meta.name,
        description: meta.description,
        scorePercent: 0,
        band: "na",
        bandLabel: "N/A",
        coachingQuestion: meta.coachingQuestion,
        detail: "Add a sample of your own writing to score this signal.",
      });
      continue;
    }
    if (insufficient) {
      signals.push({
        id,
        name: meta.name,
        description: meta.description,
        scorePercent: 0,
        band: "insufficient",
        bandLabel: "Not enough text",
        coachingQuestion: meta.coachingQuestion,
        detail: "Need at least 120 words and 8 sentences.",
      });
      continue;
    }
    let scored: { score: number; detail: string };
    switch (id) {
      case "sentence_length_variance":
        scored = scoreSentenceLengthVariance(lengths);
        break;
      case "burstiness":
        scored = scoreBurstiness(lengths);
        break;
      case "tone_consistency":
        scored = scoreToneConsistency(trimmed);
        break;
      case "topic_sentences":
        scored = scoreTopicSentences(trimmed);
        break;
      case "personal_specifics":
        scored = scorePersonalSpecifics(trimmed);
        break;
      case "stock_phrases":
        scored = scoreStockPhrases(trimmed);
        break;
      default:
        scored = { score: 0, detail: "" };
    }
    const { band, bandLabel } = bandFromScore(scored.score);
    signals.push({
      id,
      name: meta.name,
      description: meta.description,
      scorePercent: scored.score,
      band,
      bandLabel,
      coachingQuestion: meta.coachingQuestion,
      detail: scored.detail,
    });
  }

  return {
    signals,
    sentenceLengths: lengths,
    disclaimer:
      "These are writing-pattern signals for coaching. No tool, including this one, can prove whether AI wrote your draft.",
  };
}