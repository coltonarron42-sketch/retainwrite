// SOP: coaching only, never generate submission text

import type { FlowAnalysis, FlowChecksProgress, FlowFlag, LocatedSentence } from "@/lib/flow-checks/types";
import { orderFlowFlags } from "@/lib/flow-checks/progress";

export function keepFlagsOutsideSections(flags: FlowFlag[], changedSectionKeys: string[]): FlowFlag[] {
  const changed = new Set(changedSectionKeys);
  return flags.filter((flag) => !changed.has(flag.sectionKey));
}

export function mergeIncrementalFlowAnalysis(input: {
  prior: FlowAnalysis;
  newFlags: FlowFlag[];
  changedSectionKeys: string[];
  currentHashes: Record<string, string>;
  sentences: LocatedSentence[];
}): FlowAnalysis {
  const kept = keepFlagsOutsideSections(input.prior.flags, input.changedSectionKeys);
  const merged = orderFlowFlags([...kept, ...input.newFlags], input.sentences);
  return {
    v: 1,
    flags: merged,
    at: Date.now(),
    sectionHashes: input.currentHashes,
  };
}

export function reconcileFlowProgressForIncrementalRecheck(input: {
  progress: FlowChecksProgress;
  priorFlags: FlowFlag[];
  mergedFlags: FlowFlag[];
  changedSectionKeys: string[];
}): FlowChecksProgress {
  const changed = new Set(input.changedSectionKeys);
  const validIds = new Set(input.mergedFlags.map((flag) => flag.id));
  const resolved = { ...input.progress.resolved };
  for (const flag of input.priorFlags) {
    if (changed.has(flag.sectionKey)) delete resolved[flag.id];
  }
  for (const id of Object.keys(resolved)) {
    if (!validIds.has(id)) delete resolved[id];
  }
  const hasOpen = input.mergedFlags.some((flag) => !resolved[flag.id]);
  return {
    ...input.progress,
    resolved,
    finalPassDone: hasOpen ? false : input.progress.finalPassDone,
  };
}