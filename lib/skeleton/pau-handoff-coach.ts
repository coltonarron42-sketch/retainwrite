import { sectionSentenceList } from "@/lib/flow-checks/fix";
import type { SkeletonPauHandoff } from "@/lib/skeleton/pau-handoff";

const HANDOFF_ASK =
  "Coach only on revising the focus sentence in this section. Do not coach on the whole paper or other sections. Never write or rewrite the sentence for the student.";

/** Pau handoff: narrow coach context to one sentence and its neighbors (#327). */
export function skeletonPauHandoffCoachFocus(handoff: SkeletonPauHandoff): string {
  const sentences = sectionSentenceList(handoff.sectionProse);
  const before = handoff.sentenceIndex > 0 ? sentences[handoff.sentenceIndex - 1] ?? null : null;
  const after =
    handoff.sentenceIndex >= 0 && handoff.sentenceIndex < sentences.length - 1
      ? sentences[handoff.sentenceIndex + 1] ?? null
      : null;
  return [
    `Section: ${handoff.sectionTitle}`,
    `Focus sentence (${handoff.sentenceIndex + 1}): "${handoff.sentenceText}"`,
    before ? `Sentence before: "${before}"` : null,
    after ? `Sentence after: "${after}"` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

export function skeletonPauHandoffCoachRequest(handoff: SkeletonPauHandoff, studentMessage: string) {
  return {
    message: studentMessage.slice(0, 2000),
    ask: HANDOFF_ASK,
    section: handoff.sectionTitle,
    notes: skeletonPauHandoffCoachFocus(handoff).slice(0, 2000),
  };
}