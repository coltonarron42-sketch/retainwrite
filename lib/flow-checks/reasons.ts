// SOP: coaching only, never generate submission text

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

export function coachingSuggestion(flag: FlowFlag): string | null {
  if (flag.type === "transition" && flag.transitionHint?.trim()) return flag.transitionHint.trim();
  if (flag.conceptExample?.trim()) {
    return `Consider how we could write it like this: ${flag.conceptExample.trim()}`;
  }
  return null;
}