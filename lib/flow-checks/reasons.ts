// SOP: coaching only, never generate submission text

import type { FlowFlag, FlowFlagType } from "@/lib/flow-checks/types";

const BASE: Record<FlowFlagType, string> = {
  transition: "This section jump may need a clearer bridge.",
  thesis_support: "This line may not tie back to your thesis yet.",
  repeated_idea: "This idea may repeat one you already used.",
  choppy_order: "These sentences may feel out of order.",
  logic_fit: "This line may not follow smoothly from the one before it.",
  intro_conclusion: "Your conclusion may not match what the intro promised.",
  citation_count: "Your draft may be short on in-text citations for what the assignment asks.",
  citation_claim: "This sentence may need a citation from your sources.",
};

const FLAG_LABELS: Record<FlowFlagType, string> = {
  transition: "transition",
  thesis_support: "thesis connection",
  repeated_idea: "repeated idea",
  choppy_order: "sentence order",
  logic_fit: "logic flow",
  intro_conclusion: "intro-to-conclusion match",
  citation_count: "source coverage",
  citation_claim: "citation",
};

const RAW_FLAG_TYPE_PATTERNS: [RegExp, string][] = [
  [/\bcitation[\s_-]*claim\b/gi, FLAG_LABELS.citation_claim],
  [/\bcitation[\s_-]*count\b/gi, FLAG_LABELS.citation_count],
  [/\bthesis[\s_-]*support\b/gi, FLAG_LABELS.thesis_support],
  [/\brepeated[\s_-]*idea\b/gi, FLAG_LABELS.repeated_idea],
  [/\bchoppy[\s_-]*order\b/gi, FLAG_LABELS.choppy_order],
  [/\blogic[\s_-]*fit\b/gi, FLAG_LABELS.logic_fit],
  [/\bintro[\s_-]*conclusion\b/gi, FLAG_LABELS.intro_conclusion],
];

export function flagTypeLabel(type: string): string {
  const clean = type.trim().toLowerCase() as FlowFlagType;
  return FLAG_LABELS[clean] ?? "writing";
}

export function humanizeFlagLabels(text: string): string {
  let out = text;
  for (const [pattern, label] of RAW_FLAG_TYPE_PATTERNS) {
    out = out.replace(pattern, label);
  }
  return out.replace(/\b(citation)\s+citation\b/gi, "$1");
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

export function clientCoachingView(_flag: FlowFlag): ClientCoachingView {
  // #503 (QA walk 273): a Flow Check flag speaks to the student's own sentence through its reason and the
  // sentence context. It no longer carries a stock structure note, the "Consider how we could write it like this:"
  // lead-in, or a canned off-topic model sentence for the student to imitate.
  if (_flag.type === "citation_count" || _flag.type === "citation_claim") {
    // Citation flags keep their source detail (a quoted source snippet), which is not a model sentence.
    const extra = _flag.conceptExample?.trim() || null;
    return {
      structureNote: null,
      leadIn: null,
      exampleSentence: extra,
      protectExample: Boolean(extra?.startsWith('"') && extra.length > 20),
      fullText: extra,
    };
  }
  return { structureNote: null, leadIn: null, exampleSentence: null, protectExample: false, fullText: null };
}