// SOP: coaching only, never generate submission text

import { COACHING_CONCEPT_LEAD_IN } from "@/lib/flow-checks/coaching-pattern";
import type { FlowFlag, FlowFlagType } from "@/lib/flow-checks/types";

const BASE: Record<FlowFlagType, string> = {
  transition: "This jump between sections may feel abrupt.",
  thesis_support: "This paragraph may not show how the idea supports your thesis.",
  repeated_idea: "You may be repeating an idea you already covered.",
  choppy_order: "These sentences may feel out of order or choppy.",
  logic_fit: "This sentence may not follow smoothly from the line before it.",
};

export function reasonForFlagType(type: FlowFlagType): string {
  return BASE[type];
}

/** @deprecated Use clientCoachingView; kept for review strings that expect one line. */
export function coachingSuggestion(flag: FlowFlag): string | null {
  const parts = clientCoachingView(flag);
  return parts.fullText;
}

export type ClientCoachingView = {
  structureNote: string | null;
  leadIn: string | null;
  exampleSentence: string | null;
  protectExample: boolean;
  fullText: string | null;
};

export function clientCoachingView(flag: FlowFlag): ClientCoachingView {
  const exampleSentence =
    flag.type === "transition" ? flag.transitionHint?.trim() ?? null : flag.conceptExample?.trim() ?? null;
  const structureNote = flag.structureNote?.trim() ?? null;
  const leadIn = flag.type !== "transition" && exampleSentence ? COACHING_CONCEPT_LEAD_IN : null;
  const protectExample = Boolean(flag.exampleOnTopic && exampleSentence);
  const chunks = [structureNote, leadIn, exampleSentence].filter(Boolean);
  return {
    structureNote,
    leadIn,
    exampleSentence,
    protectExample,
    fullText: chunks.length ? chunks.join(" ") : null,
  };
}