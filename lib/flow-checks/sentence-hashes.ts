// SOP: coaching only, never generate submission text

import { changedSectionKeys, hashSectionSavedText } from "@/lib/papers/section-text-hash";
import { flowSentenceSlotKey, type FlowAnalysis, type LocatedSentence } from "@/lib/flow-checks/types";

/** Fingerprint of each sentence, keyed by its section and sentence slot. */
export function sentenceTextHashes(sentences: LocatedSentence[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of sentences) {
    out[flowSentenceSlotKey(row)] = hashSectionSavedText(row.text);
  }
  return out;
}

/**
 * Replace the stored sentence fingerprints for one section with the current ones.
 * Stays undefined when the analysis never stored sentence fingerprints.
 */
export function refreshSectionSentenceHashes(
  prior: Record<string, string> | undefined,
  sectionKey: string,
  sectionSentences: LocatedSentence[],
): Record<string, string> | undefined {
  if (!prior) return undefined;
  const out: Record<string, string> = {};
  for (const [key, hash] of Object.entries(prior)) {
    if (!key.startsWith(`${sectionKey}:`)) out[key] = hash;
  }
  return { ...out, ...sentenceTextHashes(sectionSentences.filter((row) => row.sectionKey === sectionKey)) };
}

/**
 * Analyses saved before sentence fingerprints existed would lose every flag and resolution in a
 * section the first time one word changes. While nothing has changed yet, hand the open plan an
 * analysis without section fingerprints so it takes the backfill path and stores both sets.
 */
export function analysisForOpenPlan(
  analysis: FlowAnalysis | null,
  currentHashes: Record<string, string>,
): FlowAnalysis | null {
  if (!analysis?.sectionHashes || analysis.sentenceHashes) return analysis;
  if (changedSectionKeys(analysis.sectionHashes, currentHashes).length > 0) return analysis;
  return { ...analysis, sectionHashes: undefined };
}
