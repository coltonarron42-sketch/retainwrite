// SOP: coaching only, never generate submission text

import { splitSentences } from "@/lib/text/sentences";
import { savedSectionText } from "@/lib/papers/student-paper";
import type { SavedDraftRow } from "@/lib/papers/draft-box";

export const SENTENCE_STORE_VERSION = 1 as const;

export type DraftSentenceRecord = {
  id: string;
  text: string;
  order: number;
  sourceIdeaIds: string[];
};

export type SectionSentenceStore = {
  v: typeof SENTENCE_STORE_VERSION;
  sentences: DraftSentenceRecord[];
};

export function sectionSentencesKey(sectionKey: string): string {
  return `draft:${sectionKey}:sentences`;
}

export function isSentenceStorageFieldKey(fieldKey: string): boolean {
  return fieldKey.startsWith("draft:") && fieldKey.endsWith(":sentences");
}

export function newSentenceId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function parseSectionSentenceStore(raw: string | null | undefined): SectionSentenceStore | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as SectionSentenceStore;
    if (parsed?.v !== SENTENCE_STORE_VERSION || !Array.isArray(parsed.sentences)) return null;
    return {
      v: SENTENCE_STORE_VERSION,
      sentences: parsed.sentences
        .filter((row) => row && typeof row.text === "string")
        .map((row, slot) => ({
          id: typeof row.id === "string" && row.id ? row.id : newSentenceId(),
          text: row.text.trim(),
          order: typeof row.order === "number" ? row.order : slot,
          sourceIdeaIds: Array.isArray(row.sourceIdeaIds)
            ? row.sourceIdeaIds.filter((id): id is string => typeof id === "string")
            : [],
        }))
        .sort((a, b) => a.order - b.order),
    };
  } catch {
    return null;
  }
}

export function encodeSectionSentenceStore(store: SectionSentenceStore): string {
  return JSON.stringify(store);
}

export function emptySentenceStore(): SectionSentenceStore {
  return { v: SENTENCE_STORE_VERSION, sentences: [] };
}

/** Legacy rows: one plain string becomes ordered sentence records without idea links. */
export function sentenceStoreFromLegacyPlainText(text: string): SectionSentenceStore {
  const prose = savedSectionText(text);
  const parts = splitSentences(prose);
  if (!parts.length && prose.trim()) {
    return {
      v: SENTENCE_STORE_VERSION,
      sentences: [{ id: newSentenceId(), text: prose.trim(), order: 0, sourceIdeaIds: [] }],
    };
  }
  return {
    v: SENTENCE_STORE_VERSION,
    sentences: parts.map((part, order) => ({
      id: newSentenceId(),
      text: part,
      order,
      sourceIdeaIds: [],
    })),
  };
}

export function loadSectionSentenceStore(
  sectionKey: string,
  rows: SavedDraftRow[],
  legacySectionText?: string | null,
): SectionSentenceStore {
  const key = sectionSentencesKey(sectionKey);
  const row = rows.find((r) => String(r.field_key ?? r.fieldKey ?? "") === key);
  const parsed = parseSectionSentenceStore(row?.draft_text ?? row?.text ?? null);
  if (parsed) return parsed;
  if (typeof legacySectionText === "string" && legacySectionText.length > 0) {
    return sentenceStoreFromLegacyPlainText(legacySectionText);
  }
  return emptySentenceStore();
}

/** Strip source idea links from sentence records (older sibling-store records are never trusted for links). */
export function stripSentenceIdeaLinks(
  records: readonly DraftSentenceRecord[],
): DraftSentenceRecord[] {
  return records
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((rec) => ({
      id: rec.id,
      text: rec.text,
      order: rec.order,
      sourceIdeaIds: [],
    }));
}

export function appendSentenceRecord(
  store: SectionSentenceStore,
  input: { text: string; sourceIdeaIds?: string[] },
): SectionSentenceStore {
  const text = input.text.replace(/\s+/g, " ").trim();
  if (!text) return store;
  const order =
    store.sentences.length > 0 ? Math.max(...store.sentences.map((s) => s.order)) + 1 : 0;
  const sourceIdeaIds = (input.sourceIdeaIds ?? []).filter((id) => typeof id === "string");
  return {
    v: SENTENCE_STORE_VERSION,
    sentences: [
      ...store.sentences,
      { id: newSentenceId(), text, order, sourceIdeaIds: [...sourceIdeaIds] },
    ],
  };
}

/** Recover locked idea ids referenced on any saved sentence (used ideas stay addressable). */
export function referencedSourceIdeaIds(store: SectionSentenceStore): Set<string> {
  const out = new Set<string>();
  for (const row of store.sentences) {
    for (const id of row.sourceIdeaIds) out.add(id);
  }
  return out;
}

export function sectionPlainTextFromSentenceStore(store: SectionSentenceStore): string {
  return store.sentences
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((row) => row.text)
    .join(" ")
    .trim();
}