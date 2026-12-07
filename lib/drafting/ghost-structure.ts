// SOP: coaching only, never generate submission text
// Internal sentence intents for Pau suggestions. Never sent to the client.

import { splitSentences } from "@/lib/text/sentences";
import { intentTextsForGhost } from "@/lib/drafting/section-intents";
import type { DraftSectionRow } from "@/lib/drafting/write-order";

export type GhostSentenceIntent = {
  id: string;
  core: string;
  keyPoints: string[];
};

export type GhostDraftStructure = {
  sections: {
    sectionKey: string;
    title: string;
    intents: GhostSentenceIntent[];
  }[];
};

/** Minimal structure from locked roadmap ideas only. */
export function ghostDraftFromLocked(sections: DraftSectionRow[]): GhostDraftStructure {
  const locked = sections.filter((s) => (s.status ?? "confirmed") === "confirmed");
  return {
    sections: locked.map((row) => {
      const ideas = intentTextsForGhost(row);
      const intents = ideas.map((text, index) => ({
        id: `${row.key}:${index}`,
        core: extractCore(text),
        keyPoints: splitSentences(text).slice(0, 3),
      }));
      return { sectionKey: row.key, title: row.title, intents };
    }),
  };
}

/** Pull a coachable noun phrase from a locked idea (e.g. leader + style). */
export function extractCore(text: string): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (!trimmed) return "";
  const words = trimmed.split(/\s+/);
  if (words.length <= 10) return trimmed;
  return words.slice(0, 10).join(" ");
}

export function suggestionCoreForIntent(
  structure: GhostDraftStructure,
  sectionKey: string,
  intentIndex: number,
): string | null {
  const section = structure.sections.find((s) => s.sectionKey === sectionKey);
  const intent = section?.intents[intentIndex];
  return intent?.core ?? null;
}

function significantTokens(phrase: string): string[] {
  return phrase
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 3);
}

/** Cheap check that student text touches this intent's core words. */
export function intentHeuristicCovered(studentText: string, intentCore: string): boolean {
  const tokens = significantTokens(intentCore);
  if (!tokens.length) return studentText.trim().length > 0;
  const hay = studentText.toLowerCase();
  const hits = tokens.filter((token) => hay.includes(token)).length;
  return hits >= Math.min(2, tokens.length);
}

/** Completion gate: enough student sentences for each intent (paraphrase allowed). */
export function sectionIntentsCovered(
  structure: GhostDraftStructure,
  sectionKey: string,
  studentText: string,
): boolean {
  const section = structure.sections.find((s) => s.sectionKey === sectionKey);
  if (!section) return false;
  const intents = section.intents;
  if (!intents.length) return studentText.trim().length > 0;
  return splitSentences(studentText).length >= intents.length;
}

/**
 * Which intent Pau should prompt next. Sentence count leads; heuristic only
 * refines when the student already wrote a line but it may not match the prior intent yet.
 */
export function promptIntentIndex(
  structure: GhostDraftStructure,
  sectionKey: string,
  studentText: string,
): number {
  const section = structure.sections.find((s) => s.sectionKey === sectionKey);
  if (!section?.intents.length) return 0;
  const intents = section.intents;
  const sentences = splitSentences(studentText);
  if (sentences.length >= intents.length) return intents.length - 1;
  for (let index = 0; index < intents.length; index += 1) {
    if (index >= sentences.length) return index;
    if (!intentHeuristicCovered(sentences[index] ?? "", intents[index]!.core)) return index;
  }
  return Math.min(sentences.length, intents.length - 1);
}

/** Client-facing payloads must not embed the structure. */
export function clientSafeDraftPayload<T extends Record<string, unknown>>(payload: T): T {
  const copy = { ...payload };
  for (const key of Object.keys(copy)) {
    if (/ghost|hidden|structure|intents/i.test(key)) delete copy[key];
  }
  return copy;
}