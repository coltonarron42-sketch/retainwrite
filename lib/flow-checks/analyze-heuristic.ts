// SOP: coaching only, never generate submission text

import { OFF_TOPIC_COACHING_EXAMPLES } from "@/lib/flow-checks/coaching-pattern";
import { reasonForFlagType } from "@/lib/flow-checks/reasons";
import { sectionKindOf } from "@/lib/drafting/section-kind";
import type { FlowFlag, LocatedSentence } from "@/lib/flow-checks/types";

const TRANSITION_OPENERS =
  /^(however|meanwhile|next|then|also|in addition|because|so|yet|still|after|before|as a result|for example)\b/i;

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3);
}

/** Deterministic flow flags for tests and no-key environments. */
export function analyzeFlowHeuristic(input: {
  sentences: LocatedSentence[];
  thesis?: string;
}): FlowFlag[] {
  const flags: FlowFlag[] = [];
  const thesisTokens = tokens(input.thesis ?? "");
  const seenPhrases = new Map<string, string>();

  for (let index = 0; index < input.sentences.length; index += 1) {
    const row = input.sentences[index]!;
    const prev = index > 0 ? input.sentences[index - 1] : null;
    const sectionStart = row.sentenceIndex === 0;
    const firstInPaper = index === 0;

    if (sectionStart && !firstInPaper && !TRANSITION_OPENERS.test(row.text.trim())) {
      flags.push({
        id: `transition:${row.sectionKey}:0`,
        type: "transition",
        sectionKey: row.sectionKey,
        sentenceIndex: row.sentenceIndex,
        reason: reasonForFlagType("transition"),
        transitionHint: OFF_TOPIC_COACHING_EXAMPLES.transition,
      });
    }

    if (prev && prev.sectionKey === row.sectionKey && row.text.split(/\s+/).length < 5) {
      flags.push({
        id: `choppy:${row.sectionKey}:${row.sentenceIndex}`,
        type: "choppy_order",
        sectionKey: row.sectionKey,
        sentenceIndex: row.sentenceIndex,
        reason: reasonForFlagType("choppy_order"),
        conceptExample: OFF_TOPIC_COACHING_EXAMPLES.choppy_order,
      });
    }

    const sectionKind = sectionKindOf(row.sectionKind);
    if (thesisTokens.length && row.sentenceIndex > 0 && sectionKind !== "intro" && sectionKind !== "conclusion") {
      const hits = tokens(row.text).filter((t) => thesisTokens.includes(t)).length;
      if (hits === 0 && row.text.split(/\s+/).length >= 8) {
        flags.push({
          id: `thesis:${row.sectionKey}:${row.sentenceIndex}`,
          type: "thesis_support",
          sectionKey: row.sectionKey,
          sentenceIndex: row.sentenceIndex,
          reason: reasonForFlagType("thesis_support"),
          conceptExample: OFF_TOPIC_COACHING_EXAMPLES.thesis_support,
        });
      }
    }

    const phrase = tokens(row.text).slice(0, 4).join(" ");
    if (phrase.length > 8) {
      const priorSection = seenPhrases.get(phrase);
      if (priorSection && priorSection !== row.sectionKey) {
        flags.push({
          id: `repeat:${row.sectionKey}:${row.sentenceIndex}`,
          type: "repeated_idea",
          sectionKey: row.sectionKey,
          sentenceIndex: row.sentenceIndex,
          reason: reasonForFlagType("repeated_idea"),
          conceptExample: OFF_TOPIC_COACHING_EXAMPLES.repeated_idea,
        });
      } else {
        seenPhrases.set(phrase, row.sectionKey);
      }
    }

    if (prev && prev.sectionKey === row.sectionKey && /^however\b/i.test(row.text) && !/\?/.test(prev.text)) {
      flags.push({
        id: `logic:${row.sectionKey}:${row.sentenceIndex}`,
        type: "logic_fit",
        sectionKey: row.sectionKey,
        sentenceIndex: row.sentenceIndex,
        reason: reasonForFlagType("logic_fit"),
        conceptExample: OFF_TOPIC_COACHING_EXAMPLES.logic_fit,
      });
    }
  }

  const introRow = input.sentences.find((row) => sectionKindOf(row.sectionKind) === "intro");
  const conclusionRow = [...input.sentences].reverse().find((row) => sectionKindOf(row.sectionKind) === "conclusion");
  if (introRow && conclusionRow) {
    const introTokens = new Set(tokens(introRow.text));
    const closeTokens = tokens(conclusionRow.text);
    const overlap = closeTokens.filter((t) => introTokens.has(t)).length;
    if (introTokens.size >= 2 && overlap < Math.min(2, closeTokens.length)) {
      flags.push({
        id: `intro_close:${conclusionRow.sectionKey}:${conclusionRow.sentenceIndex}`,
        type: "intro_conclusion",
        sectionKey: conclusionRow.sectionKey,
        sentenceIndex: conclusionRow.sentenceIndex,
        reason: reasonForFlagType("intro_conclusion"),
        conceptExample: OFF_TOPIC_COACHING_EXAMPLES.intro_conclusion,
      });
    }
  }

  const seen = new Set<string>();
  return flags.filter((flag) => {
    const key = `${flag.type}:${flag.sectionKey}:${flag.sentenceIndex}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}