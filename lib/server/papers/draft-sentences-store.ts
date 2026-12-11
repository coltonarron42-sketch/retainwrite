// SOP: coaching only, never generate submission text

import {
  DURABLE_IDEA_LINKS_SINCE,
  encodeSectionSentenceStore,
  isDurableIdeaLinkTimestamp,
  isSentenceStorageFieldKey,
  parseSectionSentenceStore,
  sanitizeSentenceRecords,
  sanitizeSiblingSentenceRecords,
  sanitizeSiblingSentenceStoreRaw,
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
    created_at?: unknown;
  }[],
  since: string = DURABLE_IDEA_LINKS_SINCE,
): Record<string, DraftSentenceRecord[]> {
  const grouped: Record<string, DraftSentenceRecord[]> = {};
  for (const row of rows) {
    const sectionKey = typeof row.section_key === "string" ? row.section_key.trim() : "";
    const text = typeof row.sentence_text === "string" ? row.sentence_text.trim() : "";
    const id = typeof row.sentence_id === "string" && row.sentence_id.trim() ? row.sentence_id.trim() : "";
    if (!sectionKey || !text || !id) continue;
    const order = typeof row.position === "number" && Number.isFinite(row.position) ? row.position : 0;
    const createdAt =
      typeof row.created_at === "string" && row.created_at.trim() ? row.created_at.trim() : undefined;
    const legacyRow = Boolean(createdAt && !isDurableIdeaLinkTimestamp(createdAt, since));
    const sourceIdeaIds =
      !legacyRow && Array.isArray(row.source_idea_ids)
        ? normalizeSourceIdeaIds(row.source_idea_ids as string[])
        : [];
    if (!grouped[sectionKey]) grouped[sectionKey] = [];
    grouped[sectionKey]!.push(
      createdAt ? { id, text, order, sourceIdeaIds, savedAt: createdAt } : { id, text, order, sourceIdeaIds },
    );
  }
  for (const key of Object.keys(grouped)) {
    grouped[key]!.sort((a, b) => a.order - b.order);
  }
  return grouped;
}

/**
 * Merge durable table records with sibling autosave rows (`draft:{sectionKey}:sentences`).
 * Table rows win per section; sibling fallbacks strip pre-#386 heuristic positional links.
 */
export function mergeAutosaveSentenceRecords(input: {
  tableSentences: Record<string, DraftSentenceRecord[]>;
  autosaveRows: readonly {
    field_key?: unknown;
    draft_text?: unknown;
    updated_at?: unknown;
  }[];
  since?: string;
}): Record<string, DraftSentenceRecord[]> {
  const since = input.since ?? DURABLE_IDEA_LINKS_SINCE;
  const sentenceRecords: Record<string, DraftSentenceRecord[]> = {};
  for (const [key, list] of Object.entries(input.tableSentences)) {
    if (!key || !Array.isArray(list) || !list.length) continue;
    sentenceRecords[key] = sanitizeSentenceRecords(list, since);
  }
  for (const row of input.autosaveRows) {
    const fieldKey = String(row.field_key ?? "");
    if (!isSentenceStorageFieldKey(fieldKey)) continue;
    const secKey = fieldKey.slice("draft:".length, -":sentences".length);
    if (!secKey || sentenceRecords[secKey]?.length) continue;
    const parsed = parseSectionSentenceStore(
      typeof row.draft_text === "string" ? row.draft_text : null,
    );
    if (parsed?.sentences.length) {
      sentenceRecords[secKey] = sanitizeSiblingSentenceRecords(
        parsed.sentences,
        typeof row.updated_at === "string" ? row.updated_at : null,
        since,
      );
    }
  }
  return sentenceRecords;
}

/**
 * Resolve the prior sentence store for a section save without copying pre-#386
 * sibling-store positional links into `paper_draft_sentences`.
 */
export function resolveExistingSectionStoreRaw(input: {
  tableRecords?: readonly DraftSentenceRecord[] | null;
  siblingRaw?: string | null;
  siblingUpdatedAt?: string | null;
  since?: string;
}): string | null {
  const since = input.since ?? DURABLE_IDEA_LINKS_SINCE;
  if (input.tableRecords?.length) {
    return encodeSectionSentenceStore({
      v: 1,
      sentences: sanitizeSentenceRecords(input.tableRecords, since),
    });
  }
  return sanitizeSiblingSentenceStoreRaw(input.siblingRaw, input.siblingUpdatedAt, since);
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
                    created_at?: unknown;
                  }[]
                | null;
              error: PostgrestErrorLike;
            }>;
          };
        };
      };
    };
    const { data, error } = await table
      .select("section_key, sentence_id, position, sentence_text, source_idea_ids, created_at")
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
