// SOP: coaching only, never generate submission text.

import { wordCount } from "@/lib/utils";
import type { SourceCard } from "@/lib/coaching/sourceCard";

/** Educational source-summary guards (spec §6–7). */

export const EXCERPT_MAX_SENTENCES = 2;
export const EXCERPT_MAX_WORDS = 50;
export const WRITTEN_SUMMARY_MIN = 45;
export const WRITTEN_SUMMARY_MAX = 90;
export const SPOKEN_SCRIPT_MIN = 35;
export const SPOKEN_SCRIPT_MAX = 75;
export const STUDENT_USE_MAX_WORDS = 40;

const BANNED_SUMMARY =
  /\bthesis\b|\byou could write\b|\btopic sentence\b|\bin your paper\b|\ba sentence you could\b|\bwrite that\b|\bpaste this\b/i;

export type SourceSummaryCard = SourceCard & {
  sourceClaim: string;
  studentClaim: string;
  studentUse: string;
  summaryWritten: string;
  spokenScript: string;
  retrievalQuestion: string;
  heldText: boolean;
  origin: "fetched" | "uploaded" | "pasted" | "none";
  isCitable: boolean;
  scholarly?: boolean;
};

export function countSentences(text: string): number {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return 0;
  const parts = t.split(/(?<=[.!?])\s+/).filter((p) => /[A-Za-z0-9]/.test(p));
  return parts.length || (t ? 1 : 0);
}

export function excerptWithinCap(excerpt: string): boolean {
  const t = excerpt.replace(/\s+/g, " ").trim();
  if (!t) return false;
  return countSentences(t) <= EXCERPT_MAX_SENTENCES && wordCount(t) <= EXCERPT_MAX_WORDS;
}

export function firstExcerpt(sourceText: string): string {
  const t = sourceText.replace(/\s+/g, " ").trim();
  if (!t) return "";
  const sentences = t.split(/(?<=[.!?])\s+/).filter((p) => /[A-Za-z0-9]/.test(p));
  const take: string[] = [];
  for (const s of sentences.slice(0, EXCERPT_MAX_SENTENCES)) {
    const next = [...take, s].join(" ");
    if (wordCount(next) > EXCERPT_MAX_WORDS) {
      const words = (take.join(" ") + (take.length ? " " : "") + s).split(/\s+/).slice(0, EXCERPT_MAX_WORDS);
      return words.join(" ");
    }
    take.push(s);
  }
  return take.join(" ");
}

export function summaryHasBannedLanguage(text: string): boolean {
  return BANNED_SUMMARY.test(text);
}

export function writtenSummaryOk(text: string): boolean {
  const n = wordCount(text);
  return n >= WRITTEN_SUMMARY_MIN && n <= WRITTEN_SUMMARY_MAX && !summaryHasBannedLanguage(text);
}

/** Spoken script is Pau's words: 35–75, one closing question, never reads the excerpt. */
export function spokenScriptOk(script: string, excerpt: string): boolean {
  const t = script.replace(/\s+/g, " ").trim();
  const n = wordCount(t);
  if (n < SPOKEN_SCRIPT_MIN || n <= 0 || n > SPOKEN_SCRIPT_MAX) return false;
  if (!/\?\s*$/.test(t)) return false;
  if (summaryHasBannedLanguage(t)) return false;
  const ex = excerpt.replace(/\s+/g, " ").trim();
  if (ex && t.includes(ex)) return false;
  // Also reject a long shared run of the excerpt (8+ consecutive words).
  if (ex && sharesRun(t, ex, 8)) return false;
  return true;
}

function sharesRun(a: string, b: string, minWords: number): boolean {
  const aw = a.toLowerCase().split(/\s+/).filter(Boolean);
  const bw = b.toLowerCase().split(/\s+/).filter(Boolean);
  if (bw.length < minWords) return false;
  const hay = ` ${aw.join(" ")} `;
  for (let i = 0; i <= bw.length - minWords; i++) {
    const run = bw.slice(i, i + minWords).join(" ");
    if (hay.includes(` ${run} `)) return true;
  }
  return false;
}

export function studentUseOk(text: string, pasteRatio = 0): { ok: true } | { ok: false; reason: string } {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return { ok: false, reason: "empty" };
  if (wordCount(t) > STUDENT_USE_MAX_WORDS) return { ok: false, reason: "too long" };
  if (pasteRatio >= 0.6) return { ok: false, reason: "pasted" };
  if (summaryHasBannedLanguage(t)) return { ok: false, reason: "banned language" };
  return { ok: true };
}

export function isCitableSource(input: { heldText: boolean; excerpt: string; sourceText?: string }): boolean {
  if (!input.heldText) return false;
  if (!excerptWithinCap(input.excerpt)) return false;
  if (input.sourceText && !input.sourceText.includes(input.excerpt.trim())) return false;
  return true;
}

/**
 * A conservative educational summary of a held source. Describes the source;
 * never writes a thesis or a paper sentence.
 */
export function composeWrittenSummary(input: {
  title?: string | null;
  url?: string | null;
  sourceText: string;
  about?: string | null;
}): string {
  const host = hostOf(input.url);
  const title = (input.title ?? "").replace(/\s+/g, " ").trim() || host || "This source";
  const about = (input.about ?? "").replace(/\s+/g, " ").trim();
  const gist = gistFrom(input.sourceText);
  const parts = [
    `${title} is a public source${host ? ` from ${host}` : ""}.`,
    about ? `It is being considered for ${about}.` : "It is a source the student can check, not a sentence for the paper.",
    gist ? `It reports: ${gist}` : "It discusses the topic in enough detail to verify a claim once the student has read it.",
    "Use it to check a fact or an example, then write the point in your own words.",
  ];
  let text = parts.join(" ");
  let words = text.split(/\s+/).filter(Boolean);
  if (words.length < WRITTEN_SUMMARY_MIN) {
    text += " Read the page, note who wrote it and when, and keep only what you can stand behind.";
    words = text.split(/\s+/).filter(Boolean);
  }
  if (words.length > WRITTEN_SUMMARY_MAX) text = words.slice(0, WRITTEN_SUMMARY_MAX).join(" ");
  return text.replace(/\s+/g, " ").trim();
}

export function composeSpokenScript(input: { title?: string | null; about?: string | null; retrievalQuestion?: string | null }): string {
  const title = (input.title ?? "this source").replace(/\s+/g, " ").trim();
  const about = (input.about ?? "this section").replace(/\s+/g, " ").trim();
  const q = (input.retrievalQuestion ?? "What's one specific finding this source actually reports?").replace(/\s+/g, " ").trim();
  const question = /\?$/.test(q) ? q : `${q}?`;
  const text =
    `Here's a short take on ${title}. It is a source you can check for ${about}, not a line for your paper. ` +
    `Look at who wrote it, what it actually claims, and whether that claim helps this section. ` +
    `I'll keep this in my own words. ${question}`;
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length > SPOKEN_SCRIPT_MAX) {
    const qWords = question.split(/\s+/).filter(Boolean);
    const room = Math.max(SPOKEN_SCRIPT_MIN, SPOKEN_SCRIPT_MAX - qWords.length);
    return [...words.slice(0, room), ...qWords].join(" ");
  }
  if (words.length < SPOKEN_SCRIPT_MIN) {
    return `${text} Take a second look at the date and the author before you lean on it.`;
  }
  return text;
}

export function defaultRetrievalQuestion(): string {
  return "What's one specific finding this source actually reports?";
}

function hostOf(url?: string | null): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function gistFrom(sourceText: string): string {
  const excerpt = firstExcerpt(sourceText);
  const words = excerpt.split(/\s+/).filter(Boolean).slice(0, 28);
  if (words.length < 8) return "";
  return words.join(" ").replace(/["“”]/g, "");
}

export function buildSourceSummaryCard(input: {
  sourceText: string;
  location: string;
  whyFitsRubric: string;
  rubricRef: string;
  lessonLink: string;
  sourceClaim: string;
  studentClaim: string;
  studentUse?: string;
  title?: string | null;
  url?: string | null;
  about?: string | null;
  origin: "fetched" | "uploaded" | "pasted";
  scholarly?: boolean;
}): SourceSummaryCard {
  const excerpt = firstExcerpt(input.sourceText);
  const summaryWritten = composeWrittenSummary({
    title: input.title,
    url: input.url,
    sourceText: input.sourceText,
    about: input.about,
  });
  const retrievalQuestion = defaultRetrievalQuestion();
  const spokenScript = composeSpokenScript({
    title: input.title,
    about: input.about,
    retrievalQuestion,
  });
  const heldText = Boolean(input.sourceText.trim());
  const card: SourceSummaryCard = {
    claim: input.sourceClaim,
    excerpt,
    location: input.location,
    whyFitsRubric: input.whyFitsRubric,
    rubricRef: input.rubricRef,
    lessonLink: input.lessonLink,
    sourceClaim: input.sourceClaim,
    studentClaim: input.studentClaim,
    studentUse: input.studentUse ?? "",
    summaryWritten,
    spokenScript,
    retrievalQuestion,
    heldText,
    origin: input.origin,
    isCitable: isCitableSource({ heldText, excerpt, sourceText: input.sourceText }),
    scholarly: input.scholarly,
  };
  return card;
}

export function guardSourceSummary(
  card: SourceSummaryCard,
  sourceText: string,
): { ok: true } | { ok: false; reason: string } {
  if (!card.rubricRef.trim()) return { ok: false, reason: "rubricRef required" };
  if (!excerptWithinCap(card.excerpt)) return { ok: false, reason: "excerpt over cap" };
  if (sourceText && !sourceText.includes(card.excerpt.trim())) return { ok: false, reason: "excerpt is not verbatim" };
  if (!writtenSummaryOk(card.summaryWritten)) return { ok: false, reason: "written summary" };
  if (!spokenScriptOk(card.spokenScript, card.excerpt)) return { ok: false, reason: "spoken script" };
  if (summaryHasBannedLanguage(card.summaryWritten) || summaryHasBannedLanguage(card.spokenScript)) {
    return { ok: false, reason: "banned language" };
  }
  if (card.isCitable && !card.heldText) return { ok: false, reason: "citable without held text" };
  return { ok: true };
}

/**
 * A short digest of research already on hand for this lead.
 * Not citable. Never invents a quote, a page, or a URL.
 * No research text: the honest lead-to-check line.
 */
export function cardFromLeadResearch(input: {
  name: string;
  idea?: string;
  concept?: string | null;
  rubricRef?: string;
  research?: string | null;
}): SourceSummaryCard {
  const raw = (input.research ?? "").replace(/\s+/g, " ").trim();
  const searchHint = /^(try |what would you search|look for a |which part of your thinking)/i.test(raw);
  const cleaned = raw
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/[“"][^”"]{0,240}[”"]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length < 40 || searchHint) return placeholderCardFromLead(input);
  const digest = cleaned.split(/\s+/).slice(0, 40).join(" ");
  const name = input.name.replace(/\s+/g, " ").trim() || "this lead";
  const url = (input.research ?? "").match(/https?:\/\/\S+/)?.[0] ?? "";
  const theirs = /from your materials/i.test(input.research ?? "");
  const label = theirs ? "From your materials." : "From a page we opened.";
  const card = placeholderCardFromLead(input);
  const written = `${label} ${name}. ${digest}`.replace(/\s+/g, " ").trim();
  return {
    ...card,
    claim: name,
    excerpt: "",
    location: url,
    summaryWritten: written,
    spokenScript: written,
    isCitable: Boolean(url || theirs),
    heldText: Boolean(url || theirs),
    origin: theirs ? "uploaded" : "fetched",
  };
}

/** A to-verify placeholder after a lead is picked, until the student pastes a quote or link. */
export function placeholderCardFromLead(input: { name: string; idea?: string; concept?: string | null; rubricRef?: string }): SourceSummaryCard {
  const name = input.name.replace(/\s+/g, " ").trim() || "this lead";
  const concept = (input.concept ?? "").replace(/\s+/g, " ").trim();
  const why = concept ? `Fits the lesson on ${concept}.` : "Fits what this section needs to show.";
  const written = `${name} is a lead to check, not a source you can cite yet. It may illustrate the idea you are working on for this section. Look it up, then paste a short quote or a link so we can verify it. Keep the wording close to the source. Ask whether this example actually shows the pattern you care about.`;
  const spoken = `${name} is a lead to check, not a source you can cite yet. Look it up, then paste a short quote or a link so we can verify it. What should we check first?`;
  return {
    claim: `${name} may illustrate this section.`,
    excerpt: "",
    location: "",
    whyFitsRubric: why,
    rubricRef: input.rubricRef ?? "lesson_concept",
    lessonLink: concept ? `Shows ${concept}`.split(/\s+/).slice(0, 12).join(" ") : "Helps this section",
    sourceClaim: `${name} may illustrate this section.`,
    studentClaim: "",
    studentUse: "",
    summaryWritten: written,
    spokenScript: spoken,
    retrievalQuestion: "What should we check first?",
    heldText: false,
    origin: "none",
    isCitable: false,
  };
}
