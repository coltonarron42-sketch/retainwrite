// SOP: coaching only, never generate submission text

import {
  encodeSectionSentenceStore,
  isSentenceStorageFieldKey,
  parseSectionSentenceStore,
  stripSentenceIdeaLinks,
  type DraftSentenceRecord,
  type SectionSentenceStore,
} from "@/lib/papers/sentence-records";

export type PaperDraftSentenceDbRow = {
  paper_id: string;
  user_id: string;
  section_key: string;
  sentence_id: string;
  position: number;
  sentence_text: string;
  source_idea_ids: string[];
  updated_at: string;
};

type PostgrestErrorLike = {
  code?: string | null;
  message?: string | null;
  details?: string | null;
} | null;

type SupabaseLike = {
  from: (table: string) => unknown;
};

/** True when migration 0018 has not been applied yet on the target database. */
export function isMissingDraftSentencesTableError(error: PostgrestErrorLike | unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { code?: unknown; message?: unknown; details?: unknown };
  const code = typeof err.code === "string" ? err.code : "";
  if (code === "42P01" || code === "PGRST205" || code === "PGRST204") return true;
  const msg = `${typeof err.message === "string" ? err.message : ""} ${typeof err.details === "string" ? err.details : ""}`.toLowerCase();
  return (
    msg.includes("paper_draft_sentences") &&
    (msg.includes("does not exist") || msg.includes("could not") || msg.includes("schema cache") || msg.includes("not found"))
  );
}

/** Normalize deduplicated string idea ids (zero, one, or many). */
export function normalizeSourceIdeaIds(ids: readonly string[] | null | undefined): string[] {
  if (!Array.isArray(ids)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of ids) {
    if (typeof raw !== "string") continue;
    const clean = raw.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

/** Map a section's ordered sentence store into rows for public.paper_draft_sentences. */
export function draftSentenceRowsFromStore(input: {
  paperId: string;
  userId: string;
  sectionKey: string;
  store: SectionSentenceStore;
  now: string;
}): PaperDraftSentenceDbRow[] {
  const ordered = input.store.sentences.slice().sort((a, b) => a.order - b.order);
  return ordered
    .filter((row) => row.text.trim().length > 0)
    .map((row, pos) => ({
      paper_id: input.paperId,
      user_id: input.userId,
      section_key: input.sectionKey,
      sentence_id: row.id,
      position: pos,
      sentence_text: row.text.trim(),
      source_idea_ids: normalizeSourceIdeaIds(row.sourceIdeaIds),
      updated_at: input.now,
    }));
}

/** Group loaded public.paper_draft_sentences rows by section_key in order. */
export function sentenceRecordsBySectionFromDbRows(
  rows: readonly {
    section_key?: unknown;
    sentence_id?: unknown;
    position?: unknown;
    sentence_text?: unknown;
    source_idea_ids?: unknown;
  }[],
): Record<string, DraftSentenceRecord[]> {
  const grouped: Record<string, DraftSentenceRecord[]> = {};
  for (const row of rows) {
    const sectionKey = typeof row.section_key === "string" ? row.section_key.trim() : "";
    const text = typeof row.sentence_text === "string" ? row.sentence_text.trim() : "";
    const id = typeof row.sentence_id === "string" && row.sentence_id.trim() ? row.sentence_id.trim() : "";
    if (!sectionKey || !text || !id) continue;
    const order = typeof row.position === "number" && Number.isFinite(row.position) ? row.position : 0;
    const sourceIdeaIds = Array.isArray(row.source_idea_ids)
      ? normalizeSourceIdeaIds(row.source_idea_ids as string[])
      : [];
    if (!grouped[sectionKey]) grouped[sectionKey] = [];
    grouped[sectionKey]!.push({ id, text, order, sourceIdeaIds });
  }
  for (const key of Object.keys(grouped)) {
    grouped[key]!.sort((a, b) => a.order - b.order);
  }
  return grouped;
}

/**
 * Merge trusted table links onto sibling-store records by sentence id.
 * Sibling-store links are always stripped; any sentence absent from the table gets [].
 */
function mergeTableLinksOntoRecords(input: {
  tableRecords?: readonly DraftSentenceRecord[] | null;
  siblingRecords?: readonly DraftSentenceRecord[] | null;
}): DraftSentenceRecord[] {
  const tableList = input.tableRecords?.length
    ? input.tableRecords
        .slice()
        .sort((a, b) => a.order - b.order)
        .map((rec) => ({
          id: rec.id,
          text: rec.text,
          order: rec.order,
          sourceIdeaIds: normalizeSourceIdeaIds(rec.sourceIdeaIds),
        }))
    : [];
  const siblingList = input.siblingRecords?.length
    ? stripSentenceIdeaLinks(input.siblingRecords)
    : [];
  if (!siblingList.length) return tableList;
  if (!tableList.length) return siblingList;
  const linksById = new Map<string, string[]>();
  for (const row of tableList) {
    linksById.set(row.id, row.sourceIdeaIds);
  }
  return siblingList.map((rec) => ({
    ...rec,
    sourceIdeaIds: linksById.get(rec.id) ?? [],
  }));
}

/**
 * Merge durable table records with sibling autosave rows (`draft:{sectionKey}:sentences`).
 * Sibling-store links are always stripped; trusted links come only from table rows by sentence id.
 */
export function mergeAutosaveSentenceRecords(input: {
  tableSentences: Record<string, DraftSentenceRecord[]>;
  autosaveRows: readonly {
    field_key?: unknown;
    draft_text?: unknown;
    updated_at?: unknown;
  }[];
}): Record<string, DraftSentenceRecord[]> {
  const siblingBySection: Record<string, DraftSentenceRecord[]> = {};
  for (const row of input.autosaveRows) {
    const fieldKey = String(row.field_key ?? "");
    if (!isSentenceStorageFieldKey(fieldKey)) continue;
    const secKey = fieldKey.slice("draft:".length, -":sentences".length);
    if (!secKey) continue;
    const parsed = parseSectionSentenceStore(
      typeof row.draft_text === "string" ? row.draft_text : null,
    );
    if (parsed?.sentences.length) {
      siblingBySection[secKey] = parsed.sentences;
    }
  }

  const sectionKeys = new Set<string>([
    ...Object.keys(input.tableSentences),
    ...Object.keys(siblingBySection),
  ]);
  const sentenceRecords: Record<string, DraftSentenceRecord[]> = {};
  for (const key of sectionKeys) {
    if (!key) continue;
    const merged = mergeTableLinksOntoRecords({
      tableRecords: input.tableSentences[key],
      siblingRecords: siblingBySection[key],
    });
    if (merged.length) {
      sentenceRecords[key] = merged;
    }
  }
  return sentenceRecords;
}

/**
 * Resolve the prior sentence store for a section save by merging trusted table links
 * onto stripped sibling-store records by sentence id.
 */
export function resolveExistingSectionStoreRaw(input: {
  tableRecords?: readonly DraftSentenceRecord[] | null;
  siblingRaw?: string | null;
}): string | null {
  const parsedSibling = parseSectionSentenceStore(input.siblingRaw);
  const merged = mergeTableLinksOntoRecords({
    tableRecords: input.tableRecords,
    siblingRecords: parsedSibling?.sentences ?? null,
  });
  if (!merged.length) return null;
  return encodeSectionSentenceStore({
    v: 1,
    sentences: merged,
  });
}

/**
 * Sync one section's durable sentence records to public.paper_draft_sentences.
 * Degrades gracefully if the table is not created yet so existing saves never fail.
 */
export async function syncSectionDraftSentences(
  supabase: SupabaseLike,
  input: {
    paperId: string;
    userId: string;
    sectionKey: string;
    store: SectionSentenceStore;
    now: string;
  },
): Promise<{ ok: boolean; degraded: boolean }> {
  try {
    const rows = draftSentenceRowsFromStore(input);
    const table = supabase.from("paper_draft_sentences") as {
      upsert: (
        values: PaperDraftSentenceDbRow[],
        opts: { onConflict: string },
      ) => Promise<{ error: PostgrestErrorLike }>;
      select: (cols: string) => {
        eq: (c: string, v: string) => {
          eq: (c: string, v: string) => {
            eq: (c: string, v: string) => Promise<{ data: { sentence_id?: string }[] | null; error: PostgrestErrorLike }>;
          };
        };
      };
      delete: () => {
        eq: (c: string, v: string) => {
          eq: (c: string, v: string) => {
            eq: (c: string, v: string) => {
              in?: (c: string, v: string[]) => Promise<{ error: PostgrestErrorLike }>;
            } & PromiseLike<{ error: PostgrestErrorLike }>;
          };
        };
      };
    };

    if (rows.length > 0) {
      const { error: upsertError } = await table.upsert(rows, {
        onConflict: "paper_id,section_key,sentence_id",
      });
      if (upsertError) {
        if (!isMissingDraftSentencesTableError(upsertError)) {
          console.warn("[draft-sentences] upsert skipped", {
            code: upsertError.code,
            message: upsertError.message,
          });
        }
        return { ok: false, degraded: true };
      }
      const { data: existingRows, error: selectError } = await table
        .select("sentence_id")
        .eq("paper_id", input.paperId)
        .eq("user_id", input.userId)
        .eq("section_key", input.sectionKey);
      if (!selectError && Array.isArray(existingRows)) {
        const keepIds = new Set(rows.map((r) => r.sentence_id));
        const staleIds = existingRows
          .map((r) => (typeof r.sentence_id === "string" ? r.sentence_id : ""))
          .filter((id) => id && !keepIds.has(id));
        if (staleIds.length > 0) {
          const delQuery = table
            .delete()
            .eq("paper_id", input.paperId)
            .eq("user_id", input.userId)
            .eq("section_key", input.sectionKey);
          if (typeof delQuery.in === "function") {
            await delQuery.in("sentence_id", staleIds);
          }
        }
      }
    } else {
      const { error: delError } = await table
        .delete()
        .eq("paper_id", input.paperId)
        .eq("user_id", input.userId)
        .eq("section_key", input.sectionKey);
      if (delError) {
        if (!isMissingDraftSentencesTableError(delError)) {
          console.warn("[draft-sentences] clear skipped", {
            code: delError.code,
            message: delError.message,
          });
        }
        return { ok: false, degraded: true };
      }
    }
    return { ok: true, degraded: false };
  } catch (err) {
    if (!isMissingDraftSentencesTableError(err)) {
      console.warn("[draft-sentences] sync degraded", {
        message: err instanceof Error ? err.message : String(err),
      });
    }
    return { ok: false, degraded: true };
  }
}

/**
 * Load durable sentence records for a paper from public.paper_draft_sentences.
 * Degrades gracefully to an empty map if the table is not created yet.
 */
export async function loadPaperDraftSentences(
  supabase: SupabaseLike,
  input: { paperId: string; userId: string },
): Promise<Record<string, DraftSentenceRecord[]>> {
  try {
    const table = supabase.from("paper_draft_sentences") as {
      select: (cols: string) => {
        eq: (c: string, v: string) => {
          eq: (c: string, v: string) => {
            order: (c: string, opts: { ascending: boolean }) => Promise<{
              data:
                | {
                    section_key?: unknown;
                    sentence_id?: unknown;
                    position?: unknown;
                    sentence_text?: unknown;
                    source_idea_ids?: unknown;
                  }[]
                | null;
              error: PostgrestErrorLike;
            }>;
          };
        };
      };
    };
    const { data, error } = await table
      .select("section_key, sentence_id, position, sentence_text, source_idea_ids")
      .eq("paper_id", input.paperId)
      .eq("user_id", input.userId)
      .order("position", { ascending: true });
    if (error) {
      if (!isMissingDraftSentencesTableError(error)) {
        console.warn("[draft-sentences] load degraded", {
          code: error.code,
          message: error.message,
        });
      }
      return {};
    }
    return sentenceRecordsBySectionFromDbRows(data ?? []);
  } catch (err) {
    if (!isMissingDraftSentencesTableError(err)) {
      console.warn("[draft-sentences] load failed", {
        message: err instanceof Error ? err.message : String(err),
      });
    }
    return {};
  }
}
