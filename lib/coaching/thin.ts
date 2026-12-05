import { isVagueNote } from "@/lib/coach/answer";
import { looksLikeLogicClaim, notesAddressAssignment, notesOnPrompt } from "@/lib/coaching/logicCheck";
import { wordCount } from "@/lib/utils";
import { teachRequest } from "@/lib/coaching/teach";
import { rulesStanceIntent } from "@/lib/stages/stance-intent";

const STOCK = new Set([
  "idk",
  "i don't know",
  "not sure",
  "whatever",
  "n/a",
  "na",
  "none",
  "nothing",
  "yes",
  "no",
]);

export type ThinResult = {
  thin: boolean;
  reason?: "short" | "stock" | "repeat";
};

export function isThinAnswer(
  answer: string,
  minWords: number,
  question?: string,
): ThinResult {
  const trimmed = answer.trim();
  const words = wordCount(trimmed);
  if (words < minWords) return { thin: true, reason: "short" };
  if (STOCK.has(trimmed.toLowerCase())) return { thin: true, reason: "stock" };
  if (question) {
    const q = question.toLowerCase().replace(/[^\w\s]/g, "").trim();
    const a = trimmed.toLowerCase().replace(/[^\w\s]/g, "").trim();
    if (a === q || (q.length > 10 && a.includes(q))) {
      return { thin: true, reason: "repeat" };
    }
  }
  return { thin: false };
}

const FILLER_START = /^(?:idk|i don't know|i dont know|not sure|whatever)\b/i;

/** Kind, clear "too short" copy (QA 10:38 #6). */
export const THIN_NOTE = "That's a start. Give me a bit more: what's the one specific point this section should make?";

const VAGUE_HEDGE =
  /\b(i guess|i think|maybe|idk|i don'?t know|kind of|kinda|sort of|stuff|things|whatever|probably|something like)\b/i;

/**
 * A short vague note gets one coaching push. A logic claim does not: the first
 * send has to reach the logic check, same as a resend.
 */
export function vaguePushInsteadOfSave(text: string): boolean {
  return isVagueNote(text) && !looksLikeLogicClaim(text);
}

/** "stuff about jobs" is a hedge. "Ask me some probing questions" is not. */
export function hedgedVagueNote(text: string): boolean {
  return VAGUE_HEDGE.test(text) && vaguePushInsteadOfSave(text);
}

export type StudentNoteRoute = "vague" | "off_task" | "proof" | "save";

/**
 * Vague hedges get the one-time push. A specific note that misses the paper
 * is off-task. A false proof stays on the logic check.
 */
export function studentNoteRoute(text: string, prompt: string, related = ""): StudentNoteRoute {
  const note = text.replace(/\s+/g, " ").trim();
  if (!note) return "save";
  if (looksLikeLogicClaim(note)) return "proof";
  const bag = related || prompt;
  const off = Boolean(prompt.trim()) && !notesOnPrompt(note, prompt, bag) && !notesAddressAssignment(note, bag);
  if (off && !hedgedVagueNote(note)) return "off_task";
  if (vaguePushInsteadOfSave(note)) return "vague";
  return "save";
}

export function probeForThinNote(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (FILLER_START.test(trimmed) || isThinAnswer(trimmed, 1).reason === "stock" || wordCount(trimmed) < 3) {
    return THIN_NOTE;
  }
  return null;
}

/**
 * Drop stock phrases, one-word notes, "idk ...", and requests to the coach
 * ("Ask me some probing questions please.") so they are never the official note.
 */
export function keptIdeas(ideas: string[]): string[] {
  return ideas.map((idea) => idea.trim()).filter((idea) => idea && !probeForThinNote(idea) && !teachRequest(idea) && rulesStanceIntent(idea) === "content");
}
