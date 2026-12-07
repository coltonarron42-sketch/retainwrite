// SOP: coaching only, never generate submission text

import { draftingSectionOrder, studentDraftText, type DraftSectionRow } from "@/lib/drafting/write-order";
import { splitSentences } from "@/lib/text/sentences";
import type { LocatedSentence } from "@/lib/flow-checks/types";

export function flattenPaperSentences(input: {
  sections: DraftSectionRow[];
  drafts: Record<string, string | null | undefined>;
}): LocatedSentence[] {
  const order = draftingSectionOrder(input.sections.filter((s) => (s.status ?? "confirmed") === "confirmed"));
  const out: LocatedSentence[] = [];
  let globalIndex = 0;
  for (const section of order) {
    const text = studentDraftText(input.drafts, section.key);
    const sentences = splitSentences(text);
    for (let sentenceIndex = 0; sentenceIndex < sentences.length; sentenceIndex += 1) {
      out.push({
        globalIndex,
        sectionKey: section.key,
        sectionTitle: section.title,
        sectionKind: section.kind,
        sentenceIndex,
        text: sentences[sentenceIndex] ?? "",
      });
      globalIndex += 1;
    }
  }
  return out;
}