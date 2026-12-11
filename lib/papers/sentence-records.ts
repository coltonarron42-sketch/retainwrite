// SOP: coaching only, never generate submission text

import { splitSentences } from "@/lib/text/sentences";
import { savedSectionText } from "@/lib/papers/student-paper";
import type { SavedDraftRow } from "@/lib/papers/draft-box";

export const SENTENCE_STORE_VERSION = 1 as const;

/**
 * ISO timestamp when Living Skeleton (#386, commit 92a68d0) shipped durable
 * per-sentence idea links. Pre-#386 sibling-store records only held heuristic
 * positional ids and must resolve to zero linked ideas ("No ideas").
 */
export const DURABLE_IDEA_LINKS_SINCE = "2026-12-11T07:35:06.000Z";

export type DraftSentenceRecord = {
  id: string;
  text: string;
  order: number;
  sourceIdeaIds: string[];
  /** ISO timestamp recorded when this sentence's links were saved; absent on pre-#386 records. */
  savedAt?: string;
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
        .map((row, slot) => {
          const savedAt =
            typeof row.savedAt === "string" && row.savedAt.trim() ? row.savedAt.trim() : undefined;
          const base: DraftSentenceRecord = {
            id: typeof row.id === "string" && row.id ? row.id : newSentenceId(),
            text: row.text.trim(),
            order: typeof row.order === "number" ? row.order : slot,
            sourceIdeaIds: Array.isArray(row.sourceIdeaIds)
              ? row.sourceIdeaIds.filter((id): id is string => typeof id === "string")
              : [],
          };
          return savedAt ? { ...base, savedAt } : base;
        })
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

export function isDurableIdeaLinkTimestamp(
  iso: string | null | undefined,
  since: string = DURABLE_IDEA_LINKS_SINCE,
): boolean {
  if (typeof iso !== "string" || !iso.trim()) return false;
  const parsed = Date.parse(iso);
  const cutoff = Date.parse(since);
  return Number.isFinite(parsed) && Number.isFinite(cutoff) && parsed >= cutoff;
}

/** True when a record explicitly carries a timestamp that predates #386 durable links. */
export function isLegacySentenceRecord(
  rec: Pick<DraftSentenceRecord, "savedAt">,
  since: string = DURABLE_IDEA_LINKS_SINCE,
): boolean {
  if (typeof rec.savedAt !== "string" || !rec.savedAt.trim()) return false;
  return !isDurableIdeaLinkTimestamp(rec.savedAt, since);
}

/** Clear pre-#386 idea links on any record whose explicit timestamp predates durable links. */
export function sanitizeSentenceRecords(
  records: readonly DraftSentenceRecord[],
  since: string = DURABLE_IDEA_LINKS_SINCE,
): DraftSentenceRecord[] {
  return records
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((rec) =>
      isLegacySentenceRecord(rec, since)
        ? { ...rec, sourceIdeaIds: [] }
        : { ...rec, sourceIdeaIds: [...rec.sourceIdeaIds] },
    );
}

/**
 * Sanitize records loaded from the sibling autosave key (`draft:{sectionKey}:sentences`).
 * Pre-#386 sibling records lack a post-#386 `savedAt` and sit in a row whose `updated_at`
 * predates #386 (or is absent), so their heuristic positional ids are cleared to [].
 */
export function sanitizeSiblingSentenceRecords(
  records: readonly DraftSentenceRecord[],
  rowUpdatedAt: string | null | undefined,
  since: string = DURABLE_IDEA_LINKS_SINCE,
): DraftSentenceRecord[] {
  const rowPostCutoff = isDurableIdeaLinkTimestamp(rowUpdatedAt, since);
  return records
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((rec) => {
      const hasSavedAt = typeof rec.savedAt === "string" && rec.savedAt.trim().length > 0;
      const trusted = hasSavedAt ? isDurableIdeaLinkTimestamp(rec.savedAt, since) : rowPostCutoff;
      return {
        ...rec,
        sourceIdeaIds: trusted ? [...rec.sourceIdeaIds] : [],
      };
    });
}

/** Parse and sanitize a raw sibling-store JSON string before reusing or syncing it. */
export function sanitizeSiblingSentenceStoreRaw(
  raw: string | null | undefined,
  rowUpdatedAt: string | null | undefined,
  since: string = DURABLE_IDEA_LINKS_SINCE,
): string | null {
  const parsed = parseSectionSentenceStore(raw);
  if (!parsed) return null;
  return encodeSectionSentenceStore({
    v: SENTENCE_STORE_VERSION,
    sentences: sanitizeSiblingSentenceRecords(parsed.sentences, rowUpdatedAt, since),
  });
}

export function appendSentenceRecord(
  store: SectionSentenceStore,
  input: { text: string; sourceIdeaIds?: string[]; savedAt?: string },
): SectionSentenceStore {
  const text = input.text.replace(/\s+/g, " ").trim();
  if (!text) return store;
  const order =
    store.sentences.length > 0 ? Math.max(...store.sentences.map((s) => s.order)) + 1 : 0;
  const sourceIdeaIds = (input.sourceIdeaIds ?? []).filter((id) => typeof id === "string");
  const savedAt =
    typeof input.savedAt === "string" && input.savedAt.trim() ? input.savedAt.trim() : undefined;
  const next: DraftSentenceRecord = savedAt
    ? { id: newSentenceId(), text, order, sourceIdeaIds: [...sourceIdeaIds], savedAt }
    : { id: newSentenceId(), text, order, sourceIdeaIds: [...sourceIdeaIds] };
  return {
    v: SENTENCE_STORE_VERSION,
    sentences: [...store.sentences, next],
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