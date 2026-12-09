// SOP: coaching only, never generate submission text

import {
  coachingStructureNote,
  exampleOverlapsStudentTopic,
  sanitizeCoachingExample,
} from "@/lib/flow-checks/coaching-pattern";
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

function attachCoachingFields(
  flag: FlowFlag,
  example: string,
  thesis: string,
  sentences: LocatedSentence[],
): FlowFlag {
  const exampleOnTopic = exampleOverlapsStudentTopic(example, thesis, sentences);
  const structureNote = coachingStructureNote(flag.type);
  if (flag.type === "transition") {
    return {
      ...flag,
      transitionHint: example,
      structureNote,
      exampleOnTopic,
    };
  }
  return {
    ...flag,
    conceptExample: example,
    structureNote,
    exampleOnTopic,
  };
}

export function normalizeFlowFlag(
  flag: FlowFlag,
  sentences: LocatedSentence[],
  _sectionKinds: Record<string, string>,
  thesis: string,
): FlowFlag | null {
  const sentence = sentences.find(
    (row) => row.sectionKey === flag.sectionKey && row.sentenceIndex === flag.sentenceIndex,
  );
  if (!flagReasonAllowed(flag, sentence)) return null;
  if (flag.type === "choppy_order" && sentence && sentence.text.split(/\s+/).length >= 10) {
    const reason = flag.reason.toLowerCase();
    if (/before|after|appears/.test(reason) && /\bexample\b/i.test(sentence.text)) return null;
  }
  if (flag.type === "citation_count" || flag.type === "citation_claim") {
    return {
      ...flag,
      structureNote: flag.structureNote?.trim() || coachingStructureNote(flag.type),
      reason: flag.reason?.trim() || reasonForFlagType(flag.type),
      conceptExample: flag.conceptExample?.trim() || undefined,
    };
  }
  const raw = flag.type === "transition" ? flag.transitionHint : flag.conceptExample;
  const example = sanitizeCoachingExample(flag.type, raw);
  return {
    ...attachCoachingFields(flag, example, thesis, sentences),
    reason: flag.reason?.trim() || reasonForFlagType(flag.type),
  };
}

export function normalizeFlowFlags(
  flags: FlowFlag[],
  sentences: LocatedSentence[],
  sectionKinds: Record<string, string>,
  thesis: string,
): FlowFlag[] {
  return flags
    .map((flag) => normalizeFlowFlag(flag, sentences, sectionKinds, thesis))
    .filter((flag): flag is FlowFlag => Boolean(flag));
}