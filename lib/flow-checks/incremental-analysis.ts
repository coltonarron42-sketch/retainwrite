// SOP: coaching only, never generate submission text

import {
  flowSentenceSlotKey,
  type FlowAnalysis,
  type FlowChecksProgress,
  type FlowFlag,
  type LocatedSentence,
} from "@/lib/flow-checks/types";
import { dedupeFlowFlags, orderFlowFlags } from "@/lib/flow-checks/progress";

export function keepFlagsOutsideSections(flags: FlowFlag[], changedSectionKeys: string[]): FlowFlag[] {
  const changed = new Set(changedSectionKeys);
  return flags.filter((flag) => !changed.has(flag.sectionKey));
}

export function unchangedSentenceKeysInSections(
  priorSentenceHashes: Record<string, string> | undefined,
  currentSentenceHashes: Record<string, string>,
  changedSectionKeys: readonly string[],
): Set<string> {
  const out = new Set<string>();
  if (!priorSentenceHashes) return out;
  const changed = new Set(changedSectionKeys);
  for (const [key, hash] of Object.entries(currentSentenceHashes)) {
    const match = /^(.*):(\d+)$/.exec(key);
    if (!match) continue;
    if (!changed.has(match[1]!)) continue;
    if (priorSentenceHashes[key] !== undefined && priorSentenceHashes[key] === hash) {
      out.add(key);
    }
  }
  return out;
}

export function mergeIncrementalFlowAnalysis(input: {
  prior: FlowAnalysis;
  newFlags: FlowFlag[];
  changedSectionKeys: string[];
  currentHashes: Record<string, string>;
  currentSentenceHashes?: Record<string, string>;
  unchangedSentenceKeys?: ReadonlySet<string>;
  sentences: LocatedSentence[];
}): FlowAnalysis {
  const unchanged = input.unchangedSentenceKeys;
  const changed = new Set(input.changedSectionKeys);
  const kept =
    unchanged && unchanged.size > 0
      ? input.prior.flags.filter(
          (flag) => !changed.has(flag.sectionKey) || unchanged.has(flowSentenceSlotKey(flag)),
        )
      : keepFlagsOutsideSections(input.prior.flags, input.changedSectionKeys);
  const incoming =
    unchanged && unchanged.size > 0
      ? input.newFlags.filter((flag) => !unchanged.has(flowSentenceSlotKey(flag)))
      : input.newFlags;
  const merged = dedupeFlowFlags(orderFlowFlags([...kept, ...incoming], input.sentences), input.sentences);
  return {
    v: 1,
    flags: merged,
    at: Date.now(),
    sectionHashes: input.currentHashes,
    ...(input.currentSentenceHashes ? { sentenceHashes: input.currentSentenceHashes } : {}),
  };
}

export function reconcileFlowProgressForIncrementalRecheck(input: {
  progress: FlowChecksProgress;
  priorFlags: FlowFlag[];
  mergedFlags: FlowFlag[];
  changedSectionKeys: string[];
  unchangedSentenceKeys?: ReadonlySet<string>;
}): FlowChecksProgress {
  const changed = new Set(input.changedSectionKeys);
  const unchanged = input.unchangedSentenceKeys;
  const validIds = new Set(input.mergedFlags.map((flag) => flag.id));
  const resolved = { ...input.progress.resolved };
  for (const flag of input.priorFlags) {
    if (!changed.has(flag.sectionKey)) continue;
    if (unchanged && unchanged.has(flowSentenceSlotKey(flag)) && validIds.has(flag.id)) continue;
    delete resolved[flag.id];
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