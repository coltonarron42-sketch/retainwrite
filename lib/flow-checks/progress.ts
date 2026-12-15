// SOP: coaching only, never generate submission text

import { isFormattingExportReady } from "@/lib/flow-checks/formatting-stage";
import type { FlowChecksProgress, FlowFlag, FlagResolution, LocatedSentence } from "@/lib/flow-checks/types";
import { sentenceContextWindow } from "@/lib/flow-checks/context";
import { clientCoachingView, coachingSuggestion } from "@/lib/flow-checks/reasons";

export function emptyFlowProgress(): FlowChecksProgress {
  return { v: 1, resolved: {} };
}

export function parseFlowProgress(raw: string | null | undefined): FlowChecksProgress {
  if (!raw?.trim()) return emptyFlowProgress();
  try {
    const parsed = JSON.parse(raw) as FlowChecksProgress;
    if (parsed?.v !== 1 || !parsed.resolved || typeof parsed.resolved !== "object") return emptyFlowProgress();
    return parsed;
  } catch {
    return emptyFlowProgress();
  }
}

/** One flag per sentence (plus section-level citation_claim and paper-level citation_count). */
export function dedupeFlowFlags(flags: FlowFlag[], sentences: LocatedSentence[]): FlowFlag[] {
  const sentenceText = new Map(
    sentences.map((row) => [
      `${row.sectionKey}:${row.sentenceIndex}`,
      row.text.replace(/\s+/g, " ").trim().toLowerCase(),
    ]),
  );
  const seen = new Set<string>();
  const out: FlowFlag[] = [];
  for (const flag of flags) {
    if (flag.id.startsWith("citation_claim:section:")) {
      const key = `${flag.type}:section:${flag.sectionKey}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(flag);
      continue;
    }
    if (flag.type === "citation_count") {
      const text = sentenceText.get(`${flag.sectionKey}:${flag.sentenceIndex}`) ?? flag.reason.slice(0, 120).toLowerCase();
      const key = `${flag.type}:paper:${flag.sectionKey}:${text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(flag);
      continue;
    }
    // #500 (walk 275): a sentence gets at most one flag across all flag types (keeping the first in input/document order).
    const slotKey = `slot:${flag.sectionKey}:${flag.sentenceIndex}`;
    const text = sentenceText.get(`${flag.sectionKey}:${flag.sentenceIndex}`);
    const textKey = text ? `sentence:${flag.sectionKey}:${text}` : null;
    if (seen.has(slotKey) || (textKey && seen.has(textKey))) continue;
    seen.add(slotKey);
    if (textKey) seen.add(textKey);
    out.push(flag);
  }
  return out;
}

/** Deduped + document-order flags for Flow UI and advance/skip resolution (see buildFlowSessionView). */
export function flowFlagsForSession(flags: FlowFlag[], sentences: LocatedSentence[]): FlowFlag[] {
  return orderFlowFlags(dedupeFlowFlags(flags, sentences), sentences);
}

export function orderFlowFlags(flags: FlowFlag[], sentences: LocatedSentence[]): FlowFlag[] {
  const rank = new Map<string, number>();
  for (const row of sentences) {
    rank.set(`${row.sectionKey}:${row.sentenceIndex}`, row.globalIndex);
  }
  return [...flags].sort((a, b) => {
    const left = rank.get(`${a.sectionKey}:${a.sentenceIndex}`) ?? 9999;
    const right = rank.get(`${b.sectionKey}:${b.sentenceIndex}`) ?? 9999;
    if (left !== right) return left - right;
    return a.id.localeCompare(b.id);
  });
}

export function nextUnresolvedFlag(flags: FlowFlag[], progress: FlowChecksProgress): FlowFlag | null {
  for (const flag of flags) {
    if (!progress.resolved[flag.id]) return flag;
  }
  return null;
}

export function markFlag(progress: FlowChecksProgress, flagId: string, resolution: FlagResolution): FlowChecksProgress {
  return {
    ...progress,
    resolved: { ...progress.resolved, [flagId]: resolution },
  };
}

export function allFlagsResolved(flags: FlowFlag[], progress: FlowChecksProgress): boolean {
  if (!flags.length) return true;
  return flags.every((flag) => Boolean(progress.resolved[flag.id]));
}

export type FlowPhase =
  | "flag"
  | "exhausted"
  | "review"
  | "final_pass"
  | "flow_clean"
  | "formatting_style_pick"
  | "formatting_opt_in"
  | "formatting_prompt"
  | "formatting_result"
  | "export_step";

export function flowPhase(
  flags: FlowFlag[],
  progress: FlowChecksProgress,
  mode: "work" | "review",
  context?: {
    assignmentStyle?: string | null;
    needsOptIn?: boolean;
    hasFormattingStyle?: boolean;
  },
): FlowPhase {
  if (mode === "review") return "review";
  const open = nextUnresolvedFlag(flags, progress);
  if (open) return "flag";
  if (progress.formattingConfirmed && isFormattingExportReady(progress)) return "export_step";
  if (progress.finalPassDone) {
    const hasStyle =
      context?.hasFormattingStyle ??
      Boolean(context?.assignmentStyle || progress.formattingStage?.style);
    if (!hasStyle) return "formatting_style_pick";
    if (context?.needsOptIn) return "formatting_opt_in";
    return "formatting_prompt";
  }
  if (allFlagsResolved(flags, progress)) return "flow_clean";
  if (!flags.length) return "flow_clean";
  return "flag";
}

export const FLOW_EXHAUSTED_MESSAGE = "That's all I had.";
export const FLOW_FINAL_PASS_LINE =
  "Going through one last time... checking that flow. Looks good, let's move on.";
export const FLOW_CLEAN_DECLARATION =
  "Your paper reads flow-clean to me. I am not reopening flags you fixed or skipped.";

/** #500 (walk 273): the closing line matches what happened. A paper that raised flags is not called flow-clean. */
export function flowClosingLine(flags: FlowFlag[], progress: FlowChecksProgress): string {
  const resolutions = flags.map((flag) => progress.resolved[flag.id]).filter(Boolean);
  if (!resolutions.length) return "Your paper reads flow-clean to me.";
  const skipped = resolutions.filter((r) => r === "skipped").length;
  const fixed = resolutions.length - skipped;
  const count = (n: number) => `${n} flag${n === 1 ? "" : "s"}`;
  const parts = [fixed ? `fixed ${count(fixed)}` : "", skipped ? `skipped ${count(skipped)}` : ""].filter(Boolean);
  return `That's the end of Flow Check. You ${parts.join(" and ")}.`;
}
export const FLOW_FORMATTING_QUESTION = "Ready for correct formatting?";

export function completeFinalPass(progress: FlowChecksProgress): FlowChecksProgress {
  return { ...progress, finalPassDone: true };
}

export function confirmFormatting(progress: FlowChecksProgress): FlowChecksProgress {
  return { ...progress, finalPassDone: true, formattingConfirmed: true };
}

export function reviewItems(
  flags: FlowFlag[],
  progress: FlowChecksProgress,
  sentences: LocatedSentence[],
): { id: string; type: FlowFlag["type"]; reason: string; status: FlagResolution; sentence: string }[] {
  return flags
    .filter((flag) => progress.resolved[flag.id])
    .map((flag) => ({
      id: flag.id,
      type: flag.type,
      reason: flag.reason,
      status: progress.resolved[flag.id]!,
      sentence: sentenceContextWindow(sentences, flag).current,
    }));
}

export function offersCitationArticleSearch(flagType: FlowFlag["type"]): boolean {
  return flagType === "citation_claim" || flagType === "citation_count";
}

/** Flow UI: show data-flow-citation-search for citation coaching flags. */
export function shouldRenderCitationArticleSearchPanel(input: {
  type: string;
  articleSearchOffered?: boolean;
}): boolean {
  if (input.articleSearchOffered !== undefined) return input.articleSearchOffered;
  return offersCitationArticleSearch(input.type as FlowFlag["type"]);
}

export function clientFlagView(
  flag: FlowFlag,
  sentences: LocatedSentence[],
): {
  id: string;
  type: FlowFlag["type"];
  reason: string;
  suggestion: string | null;
  structureNote: string | null;
  leadIn: string | null;
  exampleSentence: string | null;
  exampleProtected: boolean;
  articleSearchOffered: boolean;
  sectionKey: string;
  sectionTitle: string;
  context: { prev?: string; current: string; next?: string };
} {
  const meta = sentences.find((row) => row.sectionKey === flag.sectionKey && row.sentenceIndex === flag.sentenceIndex);
  const coaching = clientCoachingView(flag);
  return {
    id: flag.id,
    type: flag.type,
    reason: flag.reason,
    suggestion: coachingSuggestion(flag),
    structureNote: coaching.structureNote,
    leadIn: coaching.leadIn,
    exampleSentence: coaching.exampleSentence,
    exampleProtected: coaching.protectExample,
    articleSearchOffered: offersCitationArticleSearch(flag.type),
    sectionKey: flag.sectionKey,
    sectionTitle: meta?.sectionTitle ?? flag.sectionKey,
    context: sentenceContextWindow(sentences, flag),
  };
}