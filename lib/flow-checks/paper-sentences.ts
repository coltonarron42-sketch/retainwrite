// SOP: coaching only, never generate submission text

import { orderConfirmedSections as draftingSectionOrder } from "@/lib/drafting/resume-beat";
import { savedDraftProse as studentDraftText, type DraftSectionRow } from "@/lib/papers/student-paper";
import { splitSentences } from "@/lib/text/sentences";
import type { LocatedSentence } from "@/lib/flow-checks/types";

export function flattenPaperSentences(input: {
  sections: DraftSectionRow[];
  drafts: Record<string, string | null | undefined>;
  sectionSentences?: Record<string, string[]>;
}): LocatedSentence[] {
  const order = draftingSectionOrder(input.sections.filter((s) => (s.status ?? "confirmed") === "confirmed"));
  const out: LocatedSentence[] = [];
  let globalIndex = 0;
  for (const section of order) {
    const listed = input.sectionSentences?.[section.key]?.map((s) => s.trim()).filter(Boolean);
    const text = studentDraftText(input.drafts, section.key);
    const sentences = listed?.length ? listed : splitSentences(text);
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