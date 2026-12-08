// SOP: coaching only, never generate submission text

import { OFF_TOPIC_COACHING_EXAMPLES } from "@/lib/flow-checks/coaching-pattern";
import type { FlowFlagType } from "@/lib/flow-checks/types";

const OFF_TOPIC_POOL = Object.values(OFF_TOPIC_COACHING_EXAMPLES);

/** Pick a distinct off-topic example per section in one grade (#265). */
export function rotatedOffTopicExample(type: FlowFlagType, sectionIndex: number, used: Set<string>): string {
  for (let offset = 0; offset < OFF_TOPIC_POOL.length; offset += 1) {
    const candidate = OFF_TOPIC_POOL[(sectionIndex + offset) % OFF_TOPIC_POOL.length]!;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
  return OFF_TOPIC_COACHING_EXAMPLES[type];
}