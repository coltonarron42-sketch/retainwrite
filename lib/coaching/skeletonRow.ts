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
  const style = input.style?.trim() || "";
  const n = Math.max(0, input.verifiedSources);
  const tail: string[] = [];
  if (style && !(idea && idea.toLowerCase().includes(style.toLowerCase()))) tail.push(style);
  tail.push(`${n} verified source${n === 1 ? "" : "s"}`);
  if (input.wildcardLocked) tail.push(OUTSIDE_THE_BOX);
  const count = (s: string) => s.split(/\s+/).filter((w) => w && w !== "·").length;
  const tailWords = tail.reduce((n, p) => n + count(p), 0);
  const head = idea || (named.length ? named.join(" and ") : "");
  const headBit = head ? clipWordsNoEndPunct(head, Math.max(3, SKELETON_SUMMARY_MAX_WORDS - tailWords)) : "";
  return [headBit, ...tail].filter(Boolean).join(" · ");
}

function visibleLeadName(name: string): boolean {
  const t = name.replace(/\s+/g, " ").trim();
  if (!t || t.length > 48) return false;
  if (/\?["”’)]?\s*$/.test(t) || /^(what|which|how|why|who|when|where|could|should|would|does|do|is|are)\b/i.test(t)) return false;
  if (/^your lead$/i.test(t)) return false;
  return true;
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
  const best = [...cleaned].sort((a, b) => b.split(/\s+/).length - a.split(/\s+/).length)[0] ?? "";
  return best ? clipWordsNoEndPunct(best, 8) : "";
}

export function skeletonSummaryWordCount(summary: string): number {
  return summary.split(/\s+/).filter((w) => w && w !== "·").length;
}

export function skeletonSummaryWordCountOk(summary: string): boolean {
  if (/[.!?]$/.test(summary.trim())) return false;
  return skeletonSummaryWordCount(summary) <= SKELETON_SUMMARY_MAX_WORDS;
}

export function ideaLabelsFromNotes(notes: string[], max = 2): string[] {
  const line = decisionLineFromNotes(notes);
  return line ? [line].slice(0, max) : [];
}
