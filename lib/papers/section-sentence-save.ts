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

export function proseEndsWithCommittedSentence(fullPlainText: string, commitText: string): boolean {
  const prose = savedSectionText(fullPlainText);
  const commit = commitText.replace(/\s+/g, " ").trim();
  if (!commit || !prose) return false;
  if (prose === commit) return true;
  return prose.endsWith(` ${commit}`);
}

export function nextSentenceStoreForSectionSave(input: {
  existingStoreRaw: string | null | undefined;
  /** Prior `draft:{sectionKey}` text before this autosave (for legacy seeding). */
  proseBeforeSave: string;
  sentenceCommit?: SentenceCommitInput | null;
  fullPlainText: string;
}): SectionSentenceStore {
  let store = parseSectionSentenceStore(input.existingStoreRaw);
  if (!store && input.proseBeforeSave.trim()) {
    store = sentenceStoreFromLegacyPlainText(input.proseBeforeSave);
  }
  if (!store) store = emptySentenceStore();

  const commitText = input.sentenceCommit?.text?.trim();
  if (commitText) {
    if (proseEndsWithCommittedSentence(input.proseBeforeSave, commitText)) {
      return reconcileSentenceStoreWithPlainText(store, input.fullPlainText);
    }
    return appendSentenceRecord(store, {
      text: commitText,
      sourceIdeaIds: input.sentenceCommit?.sourceIdeaIds,
    });
  }
  return reconcileSentenceStoreWithPlainText(store, input.fullPlainText);
}

/** After section prose changes (e.g. flow-checks fix), refresh records without losing stable ids/links. */
export function sentenceStoreAfterSectionProseUpdate(input: {
  existingStoreRaw: string | null | undefined;
  updatedPlainText: string;
}): SectionSentenceStore {
  const store =
    parseSectionSentenceStore(input.existingStoreRaw) ??
    (input.updatedPlainText.trim() ? sentenceStoreFromLegacyPlainText(input.updatedPlainText) : emptySentenceStore());
  return reconcileSentenceStoreWithPlainText(store, input.updatedPlainText);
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