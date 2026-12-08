// SOP: coaching only, never generate submission text

import { sectionContentKey } from "@/lib/papers/draft-box";
import {
  appendSentenceRecord,
  encodeSectionSentenceStore,
  emptySentenceStore,
  parseSectionSentenceStore,
  sectionSentencesKey,
  sentenceStoreFromLegacyPlainText,
  newSentenceId,
  type SectionSentenceStore,
} from "@/lib/papers/sentence-records";
import { savedSectionText } from "@/lib/papers/student-paper";
import { splitSentences } from "@/lib/text/sentences";

export function sectionKeyFromContentFieldKey(fieldKey: string): string | null {
  if (!fieldKey.startsWith("draft:") || fieldKey.endsWith(":wip") || fieldKey.endsWith(":sentences")) {
    return null;
  }
  const sectionKey = fieldKey.slice("draft:".length);
  return sectionKey || null;
}

export function reconcileSentenceStoreWithPlainText(
  store: SectionSentenceStore,
  plainText: string,
): SectionSentenceStore {
  const prose = savedSectionText(plainText);
  const parts = splitSentences(prose);
  if (!parts.length) {
    return prose.trim() ? appendSentenceRecord(emptySentenceStore(), { text: prose.trim(), sourceIdeaIds: [] }) : emptySentenceStore();
  }
  const existing = store.sentences.slice().sort((a, b) => a.order - b.order);
  const sentences = parts.map((text, order) => {
    const prior = existing[order];
    if (prior && prior.text === text) {
      return { ...prior, order };
    }
    const byText = existing.find((row) => row.text === text);
    return {
      id: prior?.id ?? byText?.id ?? newSentenceId(),
      text,
      order,
      sourceIdeaIds: prior?.sourceIdeaIds ?? byText?.sourceIdeaIds ?? [],
    };
  });
  return { v: 1, sentences };
}

export type SentenceCommitInput = { text: string; sourceIdeaIds?: string[] };

export function nextSentenceStoreForSectionSave(input: {
  existingStoreRaw: string | null | undefined;
  legacyPlainText: string;
  sentenceCommit?: SentenceCommitInput | null;
  fullPlainText: string;
}): SectionSentenceStore {
  let store = parseSectionSentenceStore(input.existingStoreRaw);
  if (!store) {
    store = input.sentenceCommit?.text?.trim()
      ? emptySentenceStore()
      : input.legacyPlainText.trim()
        ? sentenceStoreFromLegacyPlainText(input.legacyPlainText)
        : emptySentenceStore();
  }

  if (input.sentenceCommit?.text?.trim()) {
    return appendSentenceRecord(store, {
      text: input.sentenceCommit.text,
      sourceIdeaIds: input.sentenceCommit.sourceIdeaIds,
    });
  }
  return reconcileSentenceStoreWithPlainText(store, input.fullPlainText);
}

export function sentenceAutosaveRow(sectionKey: string, store: SectionSentenceStore): {
  fieldKey: string;
  draftText: string;
  submitted: boolean;
} {
  return {
    fieldKey: sectionSentencesKey(sectionKey),
    draftText: encodeSectionSentenceStore(store),
    submitted: true,
  };
}

export function isSectionContentSave(fieldKey: string): boolean {
  const sectionKey = sectionKeyFromContentFieldKey(fieldKey);
  return sectionKey !== null && fieldKey === sectionContentKey(sectionKey);
}