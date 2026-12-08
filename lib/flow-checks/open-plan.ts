// SOP: coaching only, never generate submission text

import { changedSectionKeys } from "@/lib/papers/section-text-hash";
import type { FlowAnalysis } from "@/lib/flow-checks/types";

export type FlowChecksOpenPlan =
  | { kind: "full_initial" }
  | { kind: "reuse_cached" }
  | { kind: "backfill_hashes" }
  | { kind: "incremental"; changedSectionKeys: string[] };

export function planFlowChecksOpen(input: {
  analysis: FlowAnalysis | null;
  currentHashes: Record<string, string>;
}): FlowChecksOpenPlan {
  if (!input.analysis) return { kind: "full_initial" };
  if (!input.analysis.sectionHashes) return { kind: "backfill_hashes" };
  const changed = changedSectionKeys(input.analysis.sectionHashes, input.currentHashes);
  if (changed.length > 0) return { kind: "incremental", changedSectionKeys: changed };
  return { kind: "reuse_cached" };
}