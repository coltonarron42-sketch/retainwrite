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
  sectionPlainTextFromSentenceStore,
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

function sentenceParts(text: string): string[] {
  const prose = savedSectionText(text);
  if (!prose.trim()) return [];
  const parts = splitSentences(prose);
  return parts.length ? parts : [prose];
}

/** True when incoming prose omits at least one sentence already saved in `prior`. */
export function incomingDroppedPriorSentences(prior: string, incoming: string): boolean {
  const priorSents = sentenceParts(prior);
  if (!priorSents.length) return false;
  const inc = savedSectionText(incoming);
  return priorSents.some((s) => !inc.includes(s));
}

export function reconcileSentenceStoreWithPlainText(
  store: SectionSentenceStore,
  plainText: string,
): SectionSentenceStore {
  const prose = savedSectionText(plainText);
  const existing = store.sentences.slice().sort((a, b) => a.order - b.order);
  if (existing.length > 0 && prose.trim()) {
    const joined = savedSectionText(
      sectionPlainTextFromSentenceStore({ v: 1, sentences: existing }),
    );
    if (joined.replace(/\s+/g, " ").trim() === prose.replace(/\s+/g, " ").trim()) {
      return {
        v: 1,
        sentences: existing.map((row, order) => ({ ...row, order })),
      };
    }
  }
  const parts = splitSentences(prose);
  if (!parts.length) {
    return prose.trim() ? appendSentenceRecord(emptySentenceStore(), { text: prose.trim(), sourceIdeaIds: [] }) : emptySentenceStore();
  }
  const claimedIds = new Set<string>();
  const matchedByPos: ((typeof existing)[number] | null)[] = parts.map((text, pos) => {
    const samePos = existing[pos];
    if (samePos && samePos.text === text && !claimedIds.has(samePos.id)) {
      claimedIds.add(samePos.id);
      return samePos;
    }
    return null;
  });
  for (let pos = 0; pos < parts.length; pos += 1) {
    if (matchedByPos[pos]) continue;
    const text = parts[pos]!;
    for (const row of existing) {
      if (row.text === text && !claimedIds.has(row.id)) {
        claimedIds.add(row.id);
        matchedByPos[pos] = row;
        break;
      }
    }
  }
  const sentences = parts.map((text, order) => {
    const matched = matchedByPos[order];
    if (matched) {
      return { ...matched, text, order };
    }
    const prior = existing[order];
    if (prior && !claimedIds.has(prior.id)) {
      claimedIds.add(prior.id);
      return { ...prior, text, order };
    }
    return {
      id: newSentenceId(),
      text,
      order,
      sourceIdeaIds: [],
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
  const before = savedSectionText(input.proseBeforeSave);
  if (!store && before.trim()) {
    store = sentenceStoreFromLegacyPlainText(before);
  }
  if (!store) store = emptySentenceStore();

  const incoming = savedSectionText(input.fullPlainText);
  const commitText = input.sentenceCommit?.text?.trim();
  if (!commitText) {
    return reconcileSentenceStoreWithPlainText(store, incoming);
  }

  const ordered = store.sentences.slice().sort((a, b) => a.order - b.order);
  const lastStored = ordered.at(-1)?.text;
  const alreadyCommitted =
    proseEndsWithCommittedSentence(before, commitText) || lastStored === commitText;
  if (!alreadyCommitted) {
    store = appendSentenceRecord(store, {
      text: commitText,
      sourceIdeaIds: input.sentenceCommit?.sourceIdeaIds,
    });
  }
  const storeProse = sectionPlainTextFromSentenceStore(store);
  const commitComplete =
    !commitText ||
    proseEndsWithCommittedSentence(incoming, commitText) ||
    incoming.includes(commitText);
  const useStoreProse =
    Boolean(before && incomingDroppedPriorSentences(before, incoming)) ||
    Boolean(commitText && !commitComplete);
  const prose = useStoreProse ? storeProse : incoming || storeProse;
  return reconcileSentenceStoreWithPlainText(store, prose);
}

/**
 * Plain `draft:{section}` text to persist.
 * Full saves (no sentenceCommit) store `fullPlainText` as sent.
 * sentenceCommit saves may only append when the client dropped earlier sentences.
 */
export function persistedSectionProseForSave(input: {
  existingStoreRaw: string | null | undefined;
  proseBeforeSave: string;
  fullPlainText: string;
  sentenceCommit?: SentenceCommitInput | null;
}): string {
  const incoming = savedSectionText(input.fullPlainText);
  const commit = input.sentenceCommit?.text?.trim();
  if (!commit) return incoming;
  const store = nextSentenceStoreForSectionSave({
    existingStoreRaw: input.existingStoreRaw,
    proseBeforeSave: input.proseBeforeSave,
    sentenceCommit: input.sentenceCommit,
    fullPlainText: input.fullPlainText,
  });
  return sectionPlainTextFromSentenceStore(store);
}

/** Replace one sentence slot by position with whitespace-collapsed exact text, keeping ids and links. */
export function replaceSentenceInStore(
  store: SectionSentenceStore,
  sentencePos: number,
  newSentence: string,
): { store: SectionSentenceStore; prose: string } {
  const clean = newSentence.replace(/\s+/g, " ").trim();
  const ordered = store.sentences
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((row, order) => ({ ...row, order, sourceIdeaIds: [...row.sourceIdeaIds] }));
  if (!ordered.length) {
    const nextStore: SectionSentenceStore = clean
      ? { v: 1, sentences: [{ id: newSentenceId(), text: clean, order: 0, sourceIdeaIds: [] }] }
      : emptySentenceStore();
    return { store: nextStore, prose: sectionPlainTextFromSentenceStore(nextStore) };
  }
  if (sentencePos < 0 || sentencePos >= ordered.length) {
    const unchanged: SectionSentenceStore = { v: 1, sentences: ordered };
    return { store: unchanged, prose: sectionPlainTextFromSentenceStore(unchanged) };
  }
  if (!clean) {
    const kept = ordered
      .filter((_, pos) => pos !== sentencePos)
      .map((row, order) => ({ ...row, order }));
    const nextStore: SectionSentenceStore = { v: 1, sentences: kept };
    return { store: nextStore, prose: sectionPlainTextFromSentenceStore(nextStore) };
  }
  const target = ordered[sentencePos]!;
  ordered[sentencePos] = {
    ...target,
    text: clean,
    order: sentencePos,
    sourceIdeaIds: [...target.sourceIdeaIds],
  };
  const nextStore: SectionSentenceStore = { v: 1, sentences: ordered };
  return { store: nextStore, prose: sectionPlainTextFromSentenceStore(nextStore) };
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