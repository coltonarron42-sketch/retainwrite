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

export function skeletonDecisionTitle(roadmapTitle: string, leaders: string[], ideaLabels: string[]): string {
  const road = roadmapTitle.replace(/\s+/g, " ").trim();
  const leader = leaders.map((l) => l.trim()).filter(Boolean).join(" and ");
  const ideas = ideaLabels.map((i) => i.trim()).filter(Boolean).slice(0, 2);
  const tail = [leader, ideas.join(", ")].filter(Boolean).join(", ");
  return tail ? `${road} – ${tail}` : road;
}

export function skeletonDecisionSummary(input: {
  leaders: string[];
  style?: string | null;
  verifiedSources: number;
  wildcardLocked?: boolean;
}): string {
  const leader = input.leaders.map((l) => l.trim()).filter(Boolean).join(" and ") || "your pick";
  const n = Math.max(0, input.verifiedSources);
  const parts = [leader];
  const style = input.style?.trim();
  if (style) parts.push(style);
  parts.push(`${n} verified source${n === 1 ? "" : "s"}`);
  if (input.wildcardLocked) parts.push(OUTSIDE_THE_BOX);
  return clipWordsNoEndPunct(parts.join(" · "), SKELETON_SUMMARY_MAX_WORDS);
}

export function skeletonSummaryWordCountOk(summary: string): boolean {
  if (/[.!?]$/.test(summary.trim())) return false;
  return wordCount(summary) <= SKELETON_SUMMARY_MAX_WORDS;
}

export function ideaLabelsFromNotes(notes: string[], max = 2): string[] {
  return notes
    .map((n) =>
      n
        .replace(/\s+/g, " ")
        .trim()
        .split(/\s+/)
        .slice(0, 4)
        .join(" "),
    )
    .filter(Boolean)
    .slice(0, max);
}
