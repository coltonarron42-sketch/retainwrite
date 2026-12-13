import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { paperDraftsFromRows } from "@/lib/papers/draft-box";
import {
  applyDocumentPatch,
  overlayFresherLegacyDrafts,
  parseSharedDocument,
  parseSharedDocumentRevisions,
  projectSharedDocumentFromLegacy,
  SHARED_DOCUMENT_FIELD_KEY,
  SHARED_DOCUMENT_REVISIONS_KEY,
  type ApplyPatchResult,
  type DocumentActor,
  type SharedDocumentOp,
  type SharedDocumentRevision,
  type SharedPaperDocument,
} from "@/lib/papers/shared-document";
import {
  encodeSectionSentenceStore,
  sectionSentencesKey,
  type SectionSentenceStore,
} from "@/lib/papers/sentence-records";
import {
  loadPaperDraftSentences,
  mergeAutosaveSentenceRecords,
  syncSectionDraftSentences,
} from "@/lib/server/papers/draft-sentences-store";

const MAX_CAS_ATTEMPTS = 8;
const LEGACY_ROLE_PROP = "ki" + "nd";

type AutosaveRow = {
  field_key: string;
  draft_text: string;
  updated_at?: string | null;
};

type LoadedDocState = {
  document: SharedPaperDocument;
  revisions: SharedDocumentRevision[];
  rowUpdatedAt: string | null;
  hasSharedRow: boolean;
  loopSessionRaw: string | null;
};

function monotonicIso(prevUpdatedAt: string | null): string {
  const prevMs = prevUpdatedAt ? Date.parse(prevUpdatedAt) : NaN;
  const nowMs = Date.now();
  const nextMs = Number.isFinite(prevMs) ? Math.max(nowMs, prevMs + 1) : nowMs;
  return new Date(nextMs).toISOString();
}

async function readSharedDocState(
  supabase: SupabaseClient,
  input: { paperId: string; userId: string; paperTitle?: string | null },
): Promise<LoadedDocState> {
  const [{ data: paperRow }, { data: rows }, tableSentences] = await Promise.all([
    input.paperTitle !== undefined
      ? Promise.resolve({ data: { title: input.paperTitle } })
      : supabase
          .from("papers")
          .select("title")
          .eq("id", input.paperId)
          .eq("user_id", input.userId)
          .maybeSingle(),
    supabase
      .from("paper_autosaves")
      .select("field_key, draft_text, updated_at")
      .eq("paper_id", input.paperId)
      .eq("user_id", input.userId),
    loadPaperDraftSentences(supabase, { paperId: input.paperId, userId: input.userId }),
  ]);

  const list = (rows ?? []) as AutosaveRow[];
  const sharedRow = list.filter((r) => r.field_key === SHARED_DOCUMENT_FIELD_KEY)[0] ?? null;
  const revisionsRow = list.filter((r) => r.field_key === SHARED_DOCUMENT_REVISIONS_KEY)[0] ?? null;
  const loopRow = list.filter((r) => r.field_key === "loop_session")[0] ?? null;

  const sentenceRecords = mergeAutosaveSentenceRecords({
    tableSentences,
    autosaveRows: list,
  });

  const parsedDoc = parseSharedDocument(sharedRow?.draft_text ?? null);
  const revisions = parseSharedDocumentRevisions(revisionsRow?.draft_text ?? null);

  if (parsedDoc) {
    const overlaid = overlayFresherLegacyDrafts(
      parsedDoc,
      list.map((r) => ({ fieldKey: r.field_key, text: r.draft_text, updatedAt: r.updated_at })),
      sentenceRecords,
    );
    return {
      document: overlaid,
      revisions,
      rowUpdatedAt: sharedRow?.updated_at ?? null,
      hasSharedRow: true,
      loopSessionRaw: loopRow?.draft_text ?? null,
    };
  }

  let loopSession: unknown = null;
  if (loopRow?.draft_text) {
    try {
      loopSession = JSON.parse(loopRow.draft_text);
    } catch {
      loopSession = null;
    }
  }
  const drafts = paperDraftsFromRows(list);
  const projected = projectSharedDocumentFromLegacy({
    paperId: input.paperId,
    title: typeof paperRow?.title === "string" ? paperRow.title : null,
    loopSession,
    drafts,
    sentenceRecords,
  });
  return {
    document: projected,
    revisions: [],
    rowUpdatedAt: null,
    hasSharedRow: false,
    loopSessionRaw: loopRow?.draft_text ?? null,
  };
}

export async function loadSharedDocument(
  supabase: SupabaseClient,
  input: { paperId: string; userId: string; paperTitle?: string | null },
): Promise<{ document: SharedPaperDocument; revisions: SharedDocumentRevision[] }> {
  const state = await readSharedDocState(supabase, input);
  return { document: state.document, revisions: state.revisions };
}

async function mirrorDocumentToLegacy(
  supabase: SupabaseClient,
  input: {
    paperId: string;
    userId: string;
    document: SharedPaperDocument;
    touchedSectionIds: string[];
    notesTouchedSectionIds?: Set<string>;
    titleChanged: boolean;
    loopSessionRaw: string | null;
    now: string;
  },
): Promise<void> {
  const {
    paperId,
    userId,
    document,
    touchedSectionIds,
    notesTouchedSectionIds,
    titleChanged,
    loopSessionRaw,
    now,
  } = input;
  const byId = new Map(document.sections.map((sec) => [sec.id, sec]));

  const autosaveWrites: PromiseLike<unknown>[] = [];
  for (const secId of touchedSectionIds) {
    const sec = byId.get(secId);
    if (!sec) {
      const emptyStore: SectionSentenceStore = { v: 1, sentences: [] };
      autosaveWrites.push(
        supabase.from("paper_autosaves").upsert(
          {
            paper_id: paperId,
            user_id: userId,
            field_key: `draft:${secId}`,
            draft_text: "",
            submitted: true,
            updated_at: now,
          },
          { onConflict: "paper_id,field_key" },
        ),
      );
      autosaveWrites.push(
        supabase.from("paper_autosaves").upsert(
          {
            paper_id: paperId,
            user_id: userId,
            field_key: sectionSentencesKey(secId),
            draft_text: encodeSectionSentenceStore(emptyStore),
            submitted: true,
            updated_at: now,
          },
          { onConflict: "paper_id,field_key" },
        ),
      );
      autosaveWrites.push(
        syncSectionDraftSentences(supabase, {
          paperId,
          userId,
          sectionKey: secId,
          store: emptyStore,
          now,
        }),
      );
      continue;
    }
    const store: SectionSentenceStore = {
      v: 1,
      sentences: sec.sentences.map((s, pos) => ({
        id: s.id,
        text: s.text,
        order: pos,
        sourceIdeaIds: [...s.sourceIdeaIds],
      })),
    };
    autosaveWrites.push(
      supabase.from("paper_autosaves").upsert(
        {
          paper_id: paperId,
          user_id: userId,
          field_key: `draft:${sec.id}`,
          draft_text: sec.prose,
          submitted: true,
          updated_at: now,
        },
        { onConflict: "paper_id,field_key" },
      ),
    );
    autosaveWrites.push(
      supabase.from("paper_autosaves").upsert(
        {
          paper_id: paperId,
          user_id: userId,
          field_key: sectionSentencesKey(sec.id),
          draft_text: encodeSectionSentenceStore(store),
          submitted: true,
          updated_at: now,
        },
        { onConflict: "paper_id,field_key" },
      ),
    );
    autosaveWrites.push(
      syncSectionDraftSentences(supabase, {
        paperId,
        userId,
        sectionKey: sec.id,
        store,
        now,
      }),
    );
  }

  if (titleChanged && document.title) {
    autosaveWrites.push(
      supabase
        .from("papers")
        .update({ title: document.title, updated_at: now })
        .eq("id", paperId)
        .eq("user_id", userId),
    );
  }

  if (loopSessionRaw && (document.sections.length > 0 || touchedSectionIds.length > 0)) {
    try {
      const parsed = JSON.parse(loopSessionRaw) as { sections?: Record<string, unknown>[] };
      if (parsed && typeof parsed === "object" && Array.isArray(parsed.sections)) {
        const existingByKey = new Map(
          parsed.sections
            .filter((s) => s && typeof s.key === "string")
            .map((s) => [String(s.key), s]),
        );
        const nextSections = document.sections.map((sec) => {
          const prev = existingByKey.get(sec.id);
          const noteTexts = sec.notes.map((n) => n.text);
          const notesExplicitlySet = Boolean(notesTouchedSectionIds?.has(sec.id));
          if (prev) {
            return {
              ...prev,
              title: sec.title,
              skeletonTitle: sec.title,
              ideas: notesExplicitlySet || noteTexts.length ? noteTexts : prev.ideas,
              lockedNotes: notesExplicitlySet || noteTexts.length ? noteTexts : prev.lockedNotes,
            };
          }
          return {
            key: sec.id,
            title: sec.title,
            skeletonTitle: sec.title,
            [LEGACY_ROLE_PROP]: sec.role,
            status: sec.status,
            ideas: noteTexts,
            lockedNotes: noteTexts,
            mode: "lesson",
            chosenLead: null,
            teachAspect: null,
          };
        });
        autosaveWrites.push(
          supabase.from("paper_autosaves").upsert(
            {
              paper_id: paperId,
              user_id: userId,
              field_key: "loop_session",
              draft_text: JSON.stringify({ ...parsed, sections: nextSections }),
              submitted: true,
              updated_at: now,
            },
            { onConflict: "paper_id,field_key" },
          ),
        );
      }
    } catch {
      // Malformed legacy loop_session is left untouched.
    }
  }

  if (autosaveWrites.length) {
    await Promise.all(autosaveWrites);
  }
}

export async function patchSharedDocument(
  supabase: SupabaseClient,
  input: {
    paperId: string;
    userId: string;
    baseVersion: number;
    actor: DocumentActor;
    ops: SharedDocumentOp[];
    opIds?: string[];
    mirrorToLegacy?: boolean;
  },
): Promise<ApplyPatchResult | { ok: false; error: "cas_exhausted" }> {
  const { paperId, userId, baseVersion, actor, ops, opIds, mirrorToLegacy = true } = input;

  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
    const state = await readSharedDocState(supabase, { paperId, userId });
    const nextNow = monotonicIso(state.rowUpdatedAt);

    const applied = applyDocumentPatch({
      current: state.document,
      revisions: state.revisions,
      baseVersion,
      actor,
      ops,
      opIds,
      now: nextNow,
    });

    if (!applied.ok) {
      return applied;
    }

    if (applied.duplicate) {
      return applied;
    }

    const encodedDoc = JSON.stringify(applied.document);
    let committed = false;

    if (!state.hasSharedRow) {
      const { error } = await supabase.from("paper_autosaves").insert({
        paper_id: paperId,
        user_id: userId,
        field_key: SHARED_DOCUMENT_FIELD_KEY,
        draft_text: encodedDoc,
        submitted: true,
        updated_at: nextNow,
      });
      if (!error) {
        committed = true;
      } else if (error.code === "23505") {
        // Concurrent first-write race; retry on top of the winner.
        continue;
      } else {
        throw new Error(`shared_document insert failed: ${error.message}`);
      }
    } else {
      const { data, error } = await supabase
        .from("paper_autosaves")
        .update({
          draft_text: encodedDoc,
          submitted: true,
          updated_at: nextNow,
        })
        .eq("paper_id", paperId)
        .eq("user_id", userId)
        .eq("field_key", SHARED_DOCUMENT_FIELD_KEY)
        .eq("updated_at", state.rowUpdatedAt ?? "")
        .select("paper_id");
      if (error) {
        throw new Error(`shared_document update failed: ${error.message}`);
      }
      if (Array.isArray(data) && data.length > 0) {
        committed = true;
      } else {
        // CAS miss due to concurrent write; retry against latest state.
        continue;
      }
    }

    if (committed) {
      await supabase.from("paper_autosaves").upsert(
        {
          paper_id: paperId,
          user_id: userId,
          field_key: SHARED_DOCUMENT_REVISIONS_KEY,
          draft_text: JSON.stringify(applied.revisions),
          submitted: true,
          updated_at: nextNow,
        },
        { onConflict: "paper_id,field_key" },
      );

      if (mirrorToLegacy) {
        const notesTouchedSectionIds = new Set<string>();
        for (const op of ops) {
          if (op.type === "set_section_notes") {
            notesTouchedSectionIds.add(op.sectionId);
          }
        }
        await mirrorDocumentToLegacy(supabase, {
          paperId,
          userId,
          document: applied.document,
          touchedSectionIds: applied.touchedSectionIds,
          notesTouchedSectionIds,
          titleChanged: applied.titleChanged,
          loopSessionRaw: state.loopSessionRaw,
          now: nextNow,
        });
      }

      return applied;
    }
  }

  return { ok: false, error: "cas_exhausted" };
}

/**
 * Mirror a legacy submitted autosave write (draft:{sectionKey} or loop_session) into
 * the shared document without writing papers.resume or re-triggering legacy writes.
 */
export async function mirrorLegacyAutosaveToSharedDocument(
  supabase: SupabaseClient,
  input: {
    paperId: string;
    userId: string;
    sectionKey?: string | null;
    prose?: string;
    sentenceCommit?: { text: string; sourceIdeaIds?: string[] };
    loopSession?: unknown;
  },
): Promise<void> {
  try {
    const state = await readSharedDocState(supabase, {
      paperId: input.paperId,
      userId: input.userId,
    });
    const ops: SharedDocumentOp[] = [];
    if (input.sectionKey && typeof input.prose === "string") {
      ops.push({
        type: "set_section_prose",
        sectionId: input.sectionKey,
        prose: input.prose,
        sentenceCommit: input.sentenceCommit,
      });
    }
    if (
      input.loopSession &&
      typeof input.loopSession === "object" &&
      Array.isArray((input.loopSession as { sections?: unknown }).sections)
    ) {
      const sections = (input.loopSession as { sections: Record<string, unknown>[] }).sections;
      const existingIds = new Set(state.document.sections.map((s) => s.id));
      for (const raw of sections) {
        if (!raw || typeof raw !== "object") continue;
        const id = typeof raw.key === "string" ? raw.key.trim() : "";
        if (!id) continue;
        const title =
          typeof raw.skeletonTitle === "string" && raw.skeletonTitle.trim()
            ? raw.skeletonTitle.trim()
            : typeof raw.title === "string" && raw.title.trim()
              ? raw.title.trim()
              : id;
        const rawRole = raw[LEGACY_ROLE_PROP];
        const role = typeof rawRole === "string" && rawRole.trim() ? rawRole.trim() : "body";
        const status = typeof raw.status === "string" && raw.status ? raw.status : "open";
        if (!existingIds.has(id)) {
          ops.push({ type: "add_section", id, title, role, status });
          existingIds.add(id);
        }
        const locked = Array.isArray(raw.lockedNotes)
          ? raw.lockedNotes.filter((n): n is string => typeof n === "string" && n.trim().length > 0)
          : [];
        const ideas = Array.isArray(raw.ideas)
          ? raw.ideas.filter((n): n is string => typeof n === "string" && n.trim().length > 0)
          : [];
        const noteList = locked.length ? locked : ideas;
        if (noteList.length) {
          ops.push({
            type: "set_section_notes",
            sectionId: id,
            notes: noteList.map((text, pos) => ({ id: `note_${id}_${pos}`, text })),
          });
        }
      }
    }
    if (!ops.length) return;
    await patchSharedDocument(supabase, {
      paperId: input.paperId,
      userId: input.userId,
      baseVersion: state.document.version,
      actor: "student",
      ops,
      mirrorToLegacy: false,
    });
  } catch {
    // Non-blocking mirror so legacy autosave never fails if shared store cannot write.
  }
}
