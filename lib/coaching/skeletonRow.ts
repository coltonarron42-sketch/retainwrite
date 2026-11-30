// SOP: coaching only, never generate submission text.

import { wordCount } from "@/lib/utils";
import { OUTSIDE_THE_BOX } from "@/lib/coaching/researchCopy";

/** Code-built skeleton titles and ≤12-word decision summaries (spec §9). */

export const SKELETON_SUMMARY_MAX_WORDS = 12;

export type SkeletonDecision = {
  leaders: string[];
  style: string | null;
  ideaLabels: string[];
  verifiedSources: number;
  wildcardLocked?: boolean;
  locked: boolean;
  softTags?: string[];
};

export function clipWordsNoEndPunct(text: string, max: number): string {
  const cleaned = text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?]+$/g, "")
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  return words.slice(0, max).join(" ");
}

export function skeletonDecisionTitle(roadmapTitle: string, _leaders: string[], _ideaLabels: string[]): string {
  // QA #104: the row title is the code-built section title, not the lead plus clipped notes.
  return roadmapTitle.replace(/\s+/g, " ").trim();
}

export function skeletonDecisionSummary(input: {
  leaders: string[];
  style?: string | null;
  verifiedSources: number;
  wildcardLocked?: boolean;
  idea?: string | string[] | null;
}): string {
  const notes = Array.isArray(input.idea) ? input.idea : input.idea ? [input.idea] : [];
  const idea = decisionLineFromNotes(notes);
  const named = input.leaders.map((l) => l.trim()).filter((l) => l && visibleLeadName(l));
  const style = lockedStyleName(input.style) ?? "";
  const n = Math.max(0, input.verifiedSources);
  const tail: string[] = [];
  if (style && !(idea && idea.toLowerCase().includes(style.toLowerCase()))) tail.push(style);
  // Verified-source count is its own fact, not part of the 12-word decision (QA #104).
  tail.push(`${n} verified source${n === 1 ? "" : "s"}`);
  if (input.wildcardLocked) tail.push(OUTSIDE_THE_BOX);
  const head = idea || (named.length ? named.join(" and ") : "");
  return [head, ...tail].filter(Boolean).join(" · ");
}

function visibleLeadName(name: string): boolean {
  const t = name.replace(/\s+/g, " ").trim();
  if (!t || t.length > 48) return false;
  if (/\?["”’)]?\s*$/.test(t) || /^(what|which|how|why|who|when|where|could|should|would|does|do|is|are)\b/i.test(t)) return false;
  if (/^your lead$/i.test(t)) return false;
  return true;
}

const DANGLING_WORD = /^(and|or|but|that|the|a|an|because|so|to|of|with|for|as|if|then)$/i;

/** A placeholder, not a style the student locked. */
export function lockedStyleName(style: string | null | undefined): string | null {
  const t = (style ?? "").replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (/^(the\s+)?(assigned\s+)?concept$/i.test(t)) return null;
  if (/^something else$/i.test(t)) return null;
  return t;
}

/** Drop a tail that would end the line on "and" / "and that" / "that". */
function withoutDanglingTail(words: string[]): string[] {
  let end = words.length;
  while (end > 4 && DANGLING_WORD.test(words[end - 1] ?? "")) end -= 1;
  return words.slice(0, end);
}

/** Prefer a complete clause at or under 12 words. Never cut mid-word or mid-phrase (QA #104, #115). */
export function completeClause(text: string, max = SKELETON_SUMMARY_MAX_WORDS): string {
  const cleaned = text.replace(/\s+/g, " ").trim().replace(/[.!?]+$/g, "").trim();
  if (!cleaned) return "";
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length <= max) return withoutDanglingTail(words).join(" ");
  const clauses = cleaned.split(/\s*[,;:]\s+|\s+(?:so|but|and then|and so|and that)\s+/i).map((c) => c.trim()).filter(Boolean);
  const acc: string[] = [];
  for (const c of clauses) {
    const next = [...acc, c].join(" ").split(/\s+/).filter(Boolean);
    if (next.length <= max) acc.push(c);
    else break;
  }
  const joined = acc.join(" ").replace(/\s+/g, " ").trim();
  if (joined.split(/\s+/).filter(Boolean).length >= 4) return withoutDanglingTail(joined.split(/\s+/)).join(" ");
  return withoutDanglingTail(words.slice(0, max)).join(" ");
}

/** The student's confirmed idea, not clipped first-N-words of every message (QA #104). */
export function decisionLineFromNotes(notes: string[]): string {
  const parts = notes.flatMap((n) =>
    n
      .replace(/\s+/g, " ")
      .trim()
      .split(/(?<=[.!?])\s+|(?=\b(?:I think|I believe|My idea is that|I would say)\b)/i),
  );
  const cleaned = parts
    .map((n) => n.replace(/^(um+|uh+|so|well|like|okay|ok),?\s+/i, "").trim())
    .map((n) => n.replace(/^(i think|i believe|my idea is that|i would say that|i feel like)\s+/i, "").trim())
    .map((n) => n.replace(/[.!?]+$/g, "").trim())
    .filter((n) => n.split(/\s+/).length >= 4)
    .filter((n) => !/^(i think|my idea is that)$/i.test(n));
  // The lock is the latest idea, kept whole. A comma clause is part of the sentence (QA #118).
  const best = cleaned[cleaned.length - 1] ?? "";
  if (!best) return "";
  return withoutDanglingTail(best.split(/\s+/).filter(Boolean)).join(" ");
}

/** YOUR CLAIM follows the idea being confirmed. A quote from a replaced note does not. */
export function alertClaimQuote(stored: string | null | undefined, currentIdea: string | null | undefined): string | null {
  const idea = (currentIdea ?? "").replace(/\s+/g, " ").trim();
  const quote = (stored ?? "").replace(/\s+/g, " ").trim();
  if (!idea && !quote) return null;
  if (!quote) return idea || null;
  if (!idea) return quote;
  const ideaKey = idea.toLowerCase();
  const quoteKey = quote.toLowerCase();
  if (ideaKey.includes(quoteKey) || quoteKey.includes(ideaKey)) return quote;
  return idea;
}

/** The decision segment only; source count is a separate fact. */
export function skeletonDecisionPart(summary: string): string {
  return (summary.split(" · ")[0] ?? "").trim();
}

export function skeletonSummaryWordCount(summary: string): number {
  return skeletonDecisionPart(summary).split(/\s+/).filter((w) => w && w !== "·").length;
}

export function skeletonSummaryWordCountOk(summary: string): boolean {
  const decision = skeletonDecisionPart(summary);
  if (!decision || /[.!?]$/.test(decision)) return false;
  if (/\S[-/]$/.test(decision)) return false; // mid-word / mid-hyphen clip
  const last = decision.split(/\s+/).at(-1) ?? "";
  if (/^(and|or|but|that|the|a|an)$/i.test(last)) return false;
  return true;
}

export function ideaLabelsFromNotes(notes: string[], max = 2): string[] {
  const line = decisionLineFromNotes(notes);
  return line ? [line].slice(0, max) : [];
}
