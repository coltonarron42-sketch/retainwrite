import { sectionSentenceList } from "@/lib/flow-checks/fix";
import type { SkeletonPauHandoff } from "@/lib/skeleton/pau-handoff";

const HANDOFF_ASK =
  "Coach only on revising the focus sentence in this section. Do not coach on the whole paper or other sections. Never write or rewrite the sentence for the student.";

/** Skeleton Edit-with-Pau: the one sentence the server must coach, and nothing else. */
export type SkeletonHandoffFocus = {
  sentence: string;
  before: string | null;
  after: string | null;
  sectionTitle: string;
};

/**
 * Answer-mode / stance reading-point copy. A handoff reply must not use these.
 * "packs three ideas" and "From your reading" are what prod returned for a
 * weather sentence when the route ran the structured reading-point template.
 */
export const HANDOFF_TEMPLATE_MARKERS = [
  "packs three ideas",
  "from your reading",
  "reading point",
  "focus sentence lands",
  "which of those three pieces",
] as const;

export const HANDOFF_FOCUS_SYSTEM = `You are Pau, RetainWrite's writing coach. The student owns every sentence. Never write or rewrite their sentence.

This turn is a Skeleton handoff. Coach ONLY the focus sentence in the user message. Ignore the paper's stance, locked section ideas, and assigned readings. Do not mention reading points. Do not say the sentence packs several ideas unless that sentence itself does. Never write a replacement sentence.

Return {"paras": [string]}: one to three short coaching paragraphs about that sentence. A question is optional.`;

export const HANDOFF_EMPTY_REPLY =
  "Point at the one claim in that sentence you want a reader to see, and you'll rewrite it yourself.";

function neighbors(handoff: SkeletonPauHandoff): { before: string | null; after: string | null } {
  const sentences = sectionSentenceList(handoff.sectionProse);
  const before = handoff.sentenceIndex > 0 ? sentences[handoff.sentenceIndex - 1] ?? null : null;
  const after =
    handoff.sentenceIndex >= 0 && handoff.sentenceIndex < sentences.length - 1
      ? sentences[handoff.sentenceIndex + 1] ?? null
      : null;
  return { before, after };
}

/** Pau handoff: narrow coach context to one sentence and its neighbors (#327). */
export function skeletonPauHandoffCoachFocus(handoff: SkeletonPauHandoff): string {
  const { before, after } = neighbors(handoff);
  return [
    `Section: ${handoff.sectionTitle}`,
    `Focus sentence (${handoff.sentenceIndex + 1}): "${handoff.sentenceText}"`,
    before ? `Sentence before: "${before}"` : null,
    after ? `Sentence after: "${after}"` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

export function skeletonPauHandoffFocusPayload(handoff: SkeletonPauHandoff): SkeletonHandoffFocus {
  const { before, after } = neighbors(handoff);
  return {
    sentence: handoff.sentenceText.slice(0, 2000),
    before: before ? before.slice(0, 2000) : null,
    after: after ? after.slice(0, 2000) : null,
    sectionTitle: handoff.sectionTitle.slice(0, 200),
  };
}

export function skeletonPauHandoffCoachRequest(handoff: SkeletonPauHandoff, studentMessage: string) {
  return {
    message: studentMessage.slice(0, 2000),
    ask: HANDOFF_ASK,
    section: handoff.sectionTitle,
    notes: skeletonPauHandoffCoachFocus(handoff).slice(0, 2000),
    focus: skeletonPauHandoffFocusPayload(handoff),
  };
}

/** User message for a handoff turn. The focus sentence is the first line. */
export function skeletonHandoffUserPrompt(focus: SkeletonHandoffFocus, studentMessage: string): string {
  return [
    `FOCUS SENTENCE: "${focus.sentence.trim()}"`,
    `Section: ${focus.sectionTitle}`,
    focus.before ? `Sentence before: "${focus.before}"` : null,
    focus.after ? `Sentence after: "${focus.after}"` : null,
    "",
    `Student: ${studentMessage.trim()}`,
  ]
    .filter((line) => line !== null)
    .join("\n");
}

export function dropHandoffTemplateParas(paras: string[]): string[] {
  return paras.filter((p) => {
    const low = p.toLowerCase();
    return !HANDOFF_TEMPLATE_MARKERS.some((marker) => low.includes(marker));
  });
}