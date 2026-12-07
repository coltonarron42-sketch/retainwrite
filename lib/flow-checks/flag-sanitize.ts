// SOP: coaching only, never generate submission text

import { partialCoachingPattern } from "@/lib/flow-checks/coaching-pattern";
import { reasonForFlagType } from "@/lib/flow-checks/reasons";
import { sectionKindOf } from "@/lib/drafting/section-kind";
import type { FlowFlag, LocatedSentence } from "@/lib/flow-checks/types";

/** Drop model reasons that cannot apply to this sentence's section. */
export function flagReasonAllowed(flag: FlowFlag, sentence: LocatedSentence | undefined): boolean {
  if (!sentence) return false;
  const kind = sectionKindOf(sentence.sectionKind);
  const reason = flag.reason.toLowerCase();
  if (kind === "intro" && /late in (the )?paper|repeats thesis.*late|late in paper/i.test(reason)) return false;
  if (kind === "intro" && /repeats thesis/i.test(reason) && sentence.sentenceIndex === 0) return false;
  return true;
}

export function normalizeFlowFlag(
  flag: FlowFlag,
  sentences: LocatedSentence[],
  sectionKinds: Record<string, string>,
): FlowFlag | null {
  const sentence = sentences.find(
    (row) => row.sectionKey === flag.sectionKey && row.sentenceIndex === flag.sentenceIndex,
  );
  if (!flagReasonAllowed(flag, sentence)) return null;
  const kind = sectionKinds[flag.sectionKey] ?? "body";
  const pattern =
    partialCoachingPattern(flag.type, flag.conceptExample) ??
    partialCoachingPattern(flag.type, null);
  return {
    ...flag,
    reason: flag.reason?.trim() || reasonForFlagType(flag.type),
    transitionHint:
      flag.type === "transition"
        ? flag.transitionHint?.trim() || "Bridge from the last section with a quick look back, then your next point."
        : undefined,
    conceptExample: flag.type !== "transition" ? pattern ?? undefined : undefined,
  };
}

export function normalizeFlowFlags(
  flags: FlowFlag[],
  sentences: LocatedSentence[],
  sectionKinds: Record<string, string>,
): FlowFlag[] {
  return flags
    .map((flag) => normalizeFlowFlag(flag, sentences, sectionKinds))
    .filter((flag): flag is FlowFlag => Boolean(flag));
}