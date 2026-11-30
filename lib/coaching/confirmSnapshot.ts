// SOP: coaching only, never generate submission text.

import { ideaLabelsFromNotes, skeletonDecisionSummary, skeletonDecisionTitle, type SkeletonDecision } from "@/lib/coaching/skeletonRow";

/** confirm_snapshot stored on the section in loop_session JSON (no migration). */

export type ConfirmSnapshotCard = {
  cardId: string;
  sourceId: string;
  sourceClaim: string;
  excerpt: string;
  location: string;
  rubricRef: string;
  verificationLabel: string;
  supportsIdeaId: string | null;
  studentUse: string;
};

export type ConfirmSnapshot = {
  ideas: { id: string; text: string }[];
  leaders: { leadId: string; name: string; tier: "safe" | "wildcard" }[];
  style: string | null;
  cards: ConfirmSnapshotCard[];
  personalExamples: { id: string; text: string }[];
  citationNeeds: { rubricRef: string; satisfied: boolean }[];
  skeletonTitle: string;
  skeletonSummary: string;
  version: number;
};

export function buildConfirmSnapshot(input: {
  sectionTitle: string;
  ideas: string[];
  leaderName?: string | null;
  leaderTier?: "safe" | "wildcard";
  style?: string | null;
  cards?: ConfirmSnapshotCard[];
  personalExamples?: { id: string; text: string }[];
  citationNeeds?: { rubricRef: string; satisfied: boolean }[];
  verifiedSources?: number;
}): ConfirmSnapshot {
  const ideas = input.ideas.map((text, i) => ({ id: `idea-${i + 1}`, text }));
  const leaders = input.leaderName?.trim()
    ? [{ leadId: "lead-1", name: input.leaderName.trim(), tier: input.leaderTier ?? "safe" as const }]
    : [];
  const style = input.style?.trim() || null;
  const titles = ideaLabelsFromNotes(input.ideas);
  const skeletonTitle = skeletonDecisionTitle(input.sectionTitle, leaders.map((l) => l.name), titles);
  const skeletonSummary = skeletonDecisionSummary({
    leaders: leaders.map((l) => l.name),
    style,
    verifiedSources: input.verifiedSources ?? (input.cards ?? []).filter((c) => /verified/i.test(c.verificationLabel)).length,
    wildcardLocked: leaders.some((l) => l.tier === "wildcard"),
    idea: input.ideas,
  });
  return {
    ideas,
    leaders,
    style,
    cards: input.cards ?? [],
    personalExamples: input.personalExamples ?? [],
    citationNeeds: input.citationNeeds ?? [],
    skeletonTitle,
    skeletonSummary,
    version: 1,
  };
}

export function decisionFromSnapshot(snap: ConfirmSnapshot | null | undefined): SkeletonDecision | null {
  if (!snap) return null;
  return {
    leaders: snap.leaders.map((l) => l.name),
    style: snap.style,
    ideaLabels: snap.ideas.map((i) => i.text),
    verifiedSources: snap.cards.filter((c) => /verified/i.test(c.verificationLabel)).length,
    wildcardLocked: snap.leaders.some((l) => l.tier === "wildcard"),
    locked: true,
  };
}
