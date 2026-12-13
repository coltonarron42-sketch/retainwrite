import { after, NextResponse } from "next/server";
import { isServerOnlyField } from "@/lib/ghost/script";
import { refreshVoiceProfile } from "@/lib/server/voice/capture";
import { z } from "zod";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { autosaveDraftRows } from "@/lib/papers/autosave-rows";
import { resumeWriteAllowed, type ResumePointer } from "@/lib/papers/resume";
import {
  isSentenceStorageFieldKey,
  sectionSentencesKey,
  type SectionSentenceStore,
} from "@/lib/papers/sentence-records";
import {
  loadPaperDraftSentences,
  mergeAutosaveSentenceRecords,
  resolveExistingSectionStoreRaw,
  syncSectionDraftSentences,
} from "@/lib/server/papers/draft-sentences-store";
import {
  isSectionContentSave,
  nextSentenceStoreForSectionSave,
  persistedSectionProseForSave,
  sectionKeyFromContentFieldKey,
  sentenceAutosaveRow,
} from "@/lib/papers/section-sentence-save";
import {
  isSharedDocumentFieldKey,
  parseSharedDocument,
  SHARED_DOCUMENT_FIELD_KEY,
} from "@/lib/papers/shared-document";
import { isConversationMemoryFieldKey } from "@/lib/memory/paper-memory";
import { mirrorLegacyAutosaveToSharedDocument } from "@/lib/server/papers/shared-document-store";

export const runtime = "nodejs";

const bodySchema = z.object({
  fieldKey: z.string().min(1).max(120),
  text: z.string().max(50_000),
  submitted: z.boolean().optional(),
  resume: z
    .object({
      stage: z.number().int().min(1).max(6),
      sectionKey: z.string().max(80).nullable().optional(),
      questionId: z.string().max(80).nullable().optional(),
      screen: z.string().max(40).nullable().optional(),
      /** Client clock (ms) when this position was reached; resume compares it with the device copy. */
      at: z.number().optional(),
    })
    .optional(),
  session: z.unknown().optional(),
  sentenceCommit: z
    .object({
      text: z.string().max(10_000),
      sourceIdeaIds: z.array(z.string().max(120)).max(20).optional(),
    })
    .optional(),
});

type Ctx = { params: Promise<{ paperId: string }> };

/**
 * Who is saving, and do they own this paper. getClaims verifies the session
 * JWT signature locally when the project uses asymmetric signing keys (and
 * falls back to the Auth server otherwise), so a save no longer pays for an
 * extra network round trip. The paper read also returns current_stage so the
 * resume update does not need its own read.
 */
async function owner(paperId: string) {
  if (!z.string().uuid().safeParse(paperId).success) return null;
  if (!hasSupabaseConfig()) return null;
  const supabase = await createClient();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  const userId = !claimsError && typeof claimsData?.claims?.sub === "string" ? claimsData.claims.sub : null;
  if (!userId) return null;
  const { data: paper } = await supabase
    .from("papers")
    .select("id, current_stage, resume")
    .eq("id", paperId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!paper) return null;
  return {
    supabase,
    userId,
    currentStage: (paper.current_stage as number | null) ?? 1,
    resume: paper.resume ?? null,
  };
}

export async function GET(_request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  const auth = await owner(paperId);
  if (!auth) return NextResponse.json({ drafts: [], resume: null, session: null, sentenceRecords: {} });
  const [autosaveResult, tableSentences] = await Promise.all([
    auth.supabase
      .from("paper_autosaves")
      .select("field_key, draft_text, submitted, updated_at")
      .eq("paper_id", paperId)
      .eq("user_id", auth.userId),
    loadPaperDraftSentences(auth.supabase, { paperId, userId: auth.userId }),
  ]);
  const { data, error } = autosaveResult;
  if (error) {
    console.error("[autosave] load failed", { code: error.code, message: error.message });
    return NextResponse.json({ drafts: [], resume: null, session: null, sentenceRecords: {} });
  }
  const rows = data ?? [];
  const sessionRow = rows.find((row) => row.field_key === "loop_session");
  let session: unknown = null;
  if (sessionRow?.draft_text) {
    try {
      session = JSON.parse(sessionRow.draft_text);
    } catch {
      session = null;
    }
  }
  const sentenceRecords = mergeAutosaveSentenceRecords({
    tableSentences,
    autosaveRows: rows,
  });
  const sharedRow = rows.filter((row) => row.field_key === SHARED_DOCUMENT_FIELD_KEY)[0];
  const sharedDoc = parseSharedDocument(sharedRow?.draft_text ?? null);
  const draftList = rows
    // Server-only rows (the ghost script) and reserved shared-doc rows never reach the browser.
    .filter(
      (row) =>
        row.field_key !== "loop_session" &&
        !isServerOnlyField(row.field_key) &&
        !isSentenceStorageFieldKey(String(row.field_key ?? "")) &&
        !isSharedDocumentFieldKey(String(row.field_key ?? "")) &&
        !isConversationMemoryFieldKey(String(row.field_key ?? "")),
    )
    .map((row) => ({
      fieldKey: row.field_key,
      text: row.draft_text,
      submitted: row.submitted,
      updatedAt: row.updated_at,
    }));

  if (sharedDoc) {
    const sharedMs = Date.parse(sharedDoc.updatedAt) || 0;
    const byKey = new Map(draftList.map((entry, pos) => [entry.fieldKey, pos]));
    for (const sec of sharedDoc.sections) {
      const key = `draft:${sec.id}`;
      const existingPos = byKey.get(key);
      const existingAt = existingPos !== undefined ? draftList[existingPos]?.updatedAt : null;
      const existingMs = existingAt ? Date.parse(existingAt) || 0 : 0;
      if (sharedMs >= existingMs && sec.prose.trim()) {
        const entry = {
          fieldKey: key,
          text: sec.prose,
          submitted: true,
          updatedAt: sec.updatedAt,
        };
        if (existingPos !== undefined) {
          draftList[existingPos] = entry;
        } else {
          draftList.push(entry);
        }
        if (sec.sentences.length) {
          sentenceRecords[sec.id] = sec.sentences.map((s, pos) => ({
            id: s.id,
            text: s.text,
            order: pos,
            sourceIdeaIds: [...s.sourceIdeaIds],
          }));
        }
      }
    }
  }

  return NextResponse.json({
    drafts: draftList,
    resume: auth.resume,
    session,
    sentenceRecords,
  });
}

export async function POST(request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  const auth = await owner(paperId);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  // Reserved server-only and shared-document keys can't be written directly from the browser.
  if (
    isServerOnlyField(body.fieldKey) ||
    isSentenceStorageFieldKey(body.fieldKey) ||
    isSharedDocumentFieldKey(body.fieldKey) ||
    isConversationMemoryFieldKey(body.fieldKey)
  ) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const now = new Date().toISOString();
  let textToSave = body.text;
  let sentenceRowWrite: ReturnType<typeof sentenceAutosaveRow> | null = null;
  let sentenceStoreToSync: SectionSentenceStore | null = null;
  const sectionKey = sectionKeyFromContentFieldKey(body.fieldKey);
  if (sectionKey && body.submitted && isSectionContentSave(body.fieldKey)) {
    const sentencesKey = sectionSentencesKey(sectionKey);
    const contentKey = body.fieldKey;
    const [{ data: priorRows }, tableSentences] = await Promise.all([
      auth.supabase
        .from("paper_autosaves")
        .select("field_key, draft_text")
        .eq("paper_id", paperId)
        .eq("user_id", auth.userId)
        .in("field_key", [sentencesKey, contentKey]),
      loadPaperDraftSentences(auth.supabase, {
        paperId,
        userId: auth.userId,
      }),
    ]);
    const existing = priorRows?.find((row) => row.field_key === sentencesKey);
    const priorContent = priorRows?.find((row) => row.field_key === contentKey);
    const proseBeforeSave = String(priorContent?.draft_text ?? "");
    const existingStoreRaw = resolveExistingSectionStoreRaw({
      tableRecords: tableSentences[sectionKey],
      siblingRaw: existing?.draft_text ?? null,
    });
    textToSave = persistedSectionProseForSave({
      existingStoreRaw,
      proseBeforeSave,
      fullPlainText: body.text,
      sentenceCommit: body.sentenceCommit,
    });
    const store = nextSentenceStoreForSectionSave({
      existingStoreRaw,
      proseBeforeSave,
      sentenceCommit: body.sentenceCommit,
      fullPlainText: textToSave,
    });
    sentenceStoreToSync = store;
    sentenceRowWrite = sentenceAutosaveRow(sectionKey, store);
  }
  // One row per field. loop_session is only the session JSON, so an utterance
  // on that same key cannot overwrite it.
  const draftRows = autosaveDraftRows({
    fieldKey: body.fieldKey,
    text: textToSave,
    submitted: body.submitted,
    session: body.session,
  });
  if (body.fieldKey === "loop_session" && !draftRows.length) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  let rowsToWrite = draftRows;
  if (sentenceRowWrite) {
    rowsToWrite = [
      ...draftRows,
      {
        fieldKey: sentenceRowWrite.fieldKey,
        draftText: sentenceRowWrite.draftText,
        submitted: sentenceRowWrite.submitted,
      },
    ];
  }

  const writes: PromiseLike<{ label: string; error: { code?: string; message: string } | null }>[] = rowsToWrite.map((row) =>
    auth.supabase
      .from("paper_autosaves")
      .upsert(
        {
          paper_id: paperId,
          user_id: auth.userId,
          field_key: row.fieldKey,
          draft_text: row.draftText,
          submitted: row.submitted,
          updated_at: now,
        },
        { onConflict: "paper_id,field_key" },
      )
      .then(({ error }) => ({ label: row.fieldKey, error })),
  );
  const storedResume = auth.resume as ResumePointer | null;
  if (
    body.resume &&
    resumeWriteAllowed(
      body.resume.stage,
      auth.currentStage,
      storedResume?.screen ?? null,
      body.resume.screen ?? null,
    )
  ) {
    writes.push(
      auth.supabase
        .from("papers")
        .update({
          resume: body.resume,
          updated_at: now,
        })
        .eq("id", paperId)
        .eq("user_id", auth.userId)
        .then(({ error }) => ({ label: "resume", error })),
    );
  }
  const results = await Promise.all(writes);
  const failed = results.find((result) => result.error);
  if (failed?.error) {
    console.error(`[autosave] ${failed.label} failed`, { code: failed.error.code, message: failed.error.message });
    return NextResponse.json({ error: "Could not save." }, { status: 500 });
  }
  if (sectionKey && sentenceStoreToSync) {
    await syncSectionDraftSentences(auth.supabase, {
      paperId,
      userId: auth.userId,
      sectionKey,
      store: sentenceStoreToSync,
      now,
    });
  }
  if (body.submitted && ((sectionKey && isSectionContentSave(body.fieldKey)) || body.fieldKey === "loop_session")) {
    await mirrorLegacyAutosaveToSharedDocument(auth.supabase, {
      paperId,
      userId: auth.userId,
      sectionKey: sectionKey && isSectionContentSave(body.fieldKey) ? sectionKey : null,
      prose: sectionKey && isSectionContentSave(body.fieldKey) ? textToSave : undefined,
      sentenceCommit: body.sentenceCommit,
      loopSession: body.fieldKey === "loop_session" ? body.session : undefined,
    });
  }
  // PC-32 (Colton t219u): a saved Stage 2/3 session carries the student's newest words; the voice
  // profile picks them up quietly (throttled, after the response; never part of the save).
  if (body.session !== undefined) {
    after(() => refreshVoiceProfile(auth.supabase, paperId, auth.userId, { throttleMs: 60_000, reason: "session_save" }));
  }
  return NextResponse.json({ ok: true });
}
