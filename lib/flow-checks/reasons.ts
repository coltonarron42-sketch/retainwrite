// SOP: coaching only, never generate submission text

import { COACHING_CONCEPT_LEAD_IN } from "@/lib/flow-checks/coaching-pattern";
import type { FlowFlag, FlowFlagType } from "@/lib/flow-checks/types";

const BASE: Record<FlowFlagType, string> = {
  transition: "This section jump may need a clearer bridge.",
  thesis_support: "This line may not tie back to your thesis yet.",
  repeated_idea: "This idea may repeat one you already used.",
  choppy_order: "These sentences may feel out of order.",
  logic_fit: "This line may not follow smoothly from the one before it.",
  intro_conclusion: "Your conclusion may not match what the intro promised.",
};

/** Short transition coaching shown by default (not a replacement sentence). */
export function shortTransitionCoaching(hint: string): string {
  const sample = hint.replace(/\s+/g, " ").trim();
  const snippet = sample.split(/\s+/).slice(0, 8).join(" ");
  return `Try bridging with a phrase like “${snippet}…”`;
}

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
  if (flag.type === "transition") {
    const hint = flag.transitionHint?.trim() ?? "";
    const exampleSentence = hint ? shortTransitionCoaching(hint) : null;
    return {
      structureNote: null,
      leadIn: null,
      exampleSentence,
      protectExample: false,
      fullText: exampleSentence,
    };
  }
  const exampleSentence = flag.conceptExample?.trim() ?? null;
  const leadIn = exampleSentence ? COACHING_CONCEPT_LEAD_IN : null;
  const protectExample = Boolean(flag.exampleOnTopic && exampleSentence);
  const chunks = [leadIn, exampleSentence].filter(Boolean);
  return {
    structureNote: null,
    leadIn,
    exampleSentence,
    protectExample,
    fullText: chunks.length ? chunks.join(" ") : null,
  };
}