import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildPaperMemorySnapshot,
  CONVERSATION_MEMORY_KEY,
  formatPaperMemoryBlock,
  MAX_CONVERSATION_TURNS,
  mergeConversationTurns,
  parseConversationMemory,
  type ConversationMemoryStore,
  type ConversationTurn,
  type MemoryChannel,
  type PaperMemorySnapshot,
} from "@/lib/memory/paper-memory";
import { paperDraftsFromRows } from "@/lib/papers/draft-box";
import { overlayFresherLegacyDrafts, parseSharedDocument, parseSharedDocumentRevisions, projectSharedDocumentFromLegacy, SHARED_DOCUMENT_FIELD_KEY, SHARED_DOCUMENT_REVISIONS_KEY } from "@/lib/papers/shared-document";
import { loadPaperDraftSentences, mergeAutosaveSentenceRecords } from "@/lib/server/papers/draft-sentences-store";
import { PAPER_CONTEXT_FIELD, parseContext, type PaperContext } from "@/lib/stage1/paper-context";

const MAX_CAS_ATTEMPTS = 8;
type AutosaveRow = { field_key: string; draft_text: string; updated_at?: string | null };

function monotonicIso(prevUpdatedAt: string | null): string {
  const prevMs = prevUpdatedAt ? Date.parse(prevUpdatedAt) : NaN;
  const nowMs = Date.now();
  return new Date(Number.isFinite(prevMs) ? Math.max(nowMs, prevMs + 1) : nowMs).toISOString();
}

function makeTurnId(who: "student" | "pau", slot: number): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return `${who}_${crypto.randomUUID().slice(0, 12)}`;
  return `${who}_${Date.now().toString(36)}_${slot}_${Math.random().toString(36).slice(2, 6)}`;
}

async function readShapeBlock(paperId: string): Promise<string> {
  try {
    const { readGhost, shapeDecisionsBlock } = await import("@/lib/server/skeleton/ghost");
    const row = await readGhost(paperId);
    return shapeDecisionsBlock(row?.shape ?? null);
  } catch {
    return "";
  }
}

export async function loadPaperMemory(
  supabase: SupabaseClient,
  input: {
    paperId: string;
    userId?: string | null;
    query?: string | null;
    sectionKey?: string | null;
    flagId?: string | null;
    maxChars?: number;
    recentCap?: number;
    skipShape?: boolean;
    excludeText?: string | null;
  },
): Promise<{ snapshot: PaperMemorySnapshot; block: string; legacyCtx: PaperContext }> {
  const { paperId, userId, query, sectionKey, flagId, maxChars, recentCap, skipShape, excludeText } = input;
  const isFlag = Boolean(flagId?.trim());
  const [paperRes, assignmentRes, filesRes, intakeRes, savesRes, tableSentences, shapeBlock] = await Promise.all([
    supabase.from("papers").select("title, assignment_prompt, required_length, citation_style").eq("id", paperId).maybeSingle(),
    supabase.from("assignments").select("raw_text, requirements, story_angle").eq("paper_id", paperId).maybeSingle(),
    isFlag ? Promise.resolve({ data: [] }) : supabase.from("assignment_files").select("filename, mime").eq("paper_id", paperId),
    supabase.from("intake_answers").select("question_text, answer_text, created_at").eq("paper_id", paperId),
    supabase.from("paper_autosaves").select("field_key, draft_text, updated_at").eq("paper_id", paperId),
    userId && !isFlag ? loadPaperDraftSentences(supabase, { paperId, userId }).catch(() => ({})) : Promise.resolve({}),
    skipShape ? Promise.resolve("") : readShapeBlock(paperId),
  ]);

  const rawRows = Array.isArray(savesRes.data) ? (savesRes.data as AutosaveRow[]) : [];
  const autosaveRows = rawRows.filter((row) => row.field_key !== "server:ghost_script");
  const byKey = (key: string) => autosaveRows.filter((r) => r.field_key === key)[0] ?? null;
  const sharedRow = byKey(SHARED_DOCUMENT_FIELD_KEY);
  const revisionsRow = byKey(SHARED_DOCUMENT_REVISIONS_KEY);
  const loopRow = byKey("loop_session");
  const legacyCtx = parseContext(byKey(PAPER_CONTEXT_FIELD)?.draft_text ?? null);
  const sentenceRecords = mergeAutosaveSentenceRecords({ tableSentences, autosaveRows });

  const parsedDoc = parseSharedDocument(sharedRow?.draft_text ?? null);
  const revisions = parseSharedDocumentRevisions(revisionsRow?.draft_text ?? null);
  let sharedDoc = parsedDoc
    ? overlayFresherLegacyDrafts(parsedDoc, autosaveRows.map((r) => ({ fieldKey: r.field_key, text: r.draft_text, updatedAt: r.updated_at })), sentenceRecords)
    : null;
  if (!sharedDoc) {
    let loopSession: unknown = null;
    try { loopSession = loopRow?.draft_text ? JSON.parse(loopRow.draft_text) : null; } catch { loopSession = null; }
    sharedDoc = projectSharedDocumentFromLegacy({
      paperId,
      title: typeof paperRes.data?.title === "string" ? paperRes.data.title : null,
      loopSession,
      drafts: paperDraftsFromRows(autosaveRows),
      sentenceRecords,
    });
  }

  const snapshot = buildPaperMemorySnapshot({
    paperId,
    paper: (paperRes.data ?? null) as { title?: string | null; assignment_prompt?: string | null; required_length?: string | null; citation_style?: string | null } | null,
    assignment: (assignmentRes.data ?? null) as { raw_text?: string | null; requirements?: unknown; story_angle?: unknown } | null,
    assignmentFiles: Array.isArray(filesRes.data) ? (filesRes.data as { filename?: string | null; mime?: string | null }[]) : [],
    intakeAnswers: Array.isArray(intakeRes.data) ? (intakeRes.data as { question_text?: string | null; answer_text?: string | null; created_at?: string | null }[]) : [],
    autosaveRows,
    sharedDoc,
    revisions,
    shapeBlock,
  });
  return { snapshot, block: formatPaperMemoryBlock(snapshot, { query, sectionKey, flagId, maxChars, recentCap, excludeText }), legacyCtx };
}

export async function loadPaperMemoryBlock(
  supabase: SupabaseClient,
  paperId: string,
  opts?: {
    userId?: string | null;
    query?: string | null;
    sectionKey?: string | null;
    flagId?: string | null;
    maxChars?: number;
    recentCap?: number;
    skipShape?: boolean;
    excludeText?: string | null;
  },
): Promise<{ ctx: PaperContext; block: string; snapshot: PaperMemorySnapshot }> {
  const { snapshot, block, legacyCtx } = await loadPaperMemory(supabase, {
    paperId,
    userId: opts?.userId,
    query: opts?.query,
    sectionKey: opts?.sectionKey,
    flagId: opts?.flagId,
    maxChars: opts?.maxChars,
    recentCap: opts?.recentCap,
    skipShape: opts?.skipShape,
    excludeText: opts?.excludeText,
  });
  return { ctx: legacyCtx, block, snapshot };
}

export async function appendConversationTurns(
  supabase: SupabaseClient,
  input: {
    paperId: string;
    userId: string;
    turns: readonly { id?: string; who: "student" | "pau"; text: string; channel: MemoryChannel; sectionKey?: string | null; flagId?: string | null; at?: string }[];
  },
): Promise<ConversationMemoryStore> {
  const { paperId, userId, turns } = input;
  const cleaned = turns
    .map((t, slot) => ({
      id: t.id?.trim() || makeTurnId(t.who, slot),
      who: t.who,
      text: t.text.replace(/\s+/g, " ").trim().slice(0, 2000),
      channel: t.channel,
      sectionKey: t.sectionKey ?? null,
      ...(t.flagId?.trim() ? { flagId: t.flagId.trim() } : {}),
      at: t.at ?? "",
    }))
    .filter((t) => t.text.length > 0);

  if (!cleaned.length) {
    const { data: row } = await supabase.from("paper_autosaves").select("draft_text").eq("paper_id", paperId).eq("field_key", CONVERSATION_MEMORY_KEY).maybeSingle();
    return parseConversationMemory(row?.draft_text ?? null);
  }

  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
    const { data: row } = await supabase.from("paper_autosaves").select("draft_text, updated_at").eq("paper_id", paperId).eq("field_key", CONVERSATION_MEMORY_KEY).maybeSingle();
    const prev = parseConversationMemory(row?.draft_text ?? null);
    const nextNow = monotonicIso(typeof row?.updated_at === "string" ? row.updated_at : null);
    const stamped: ConversationTurn[] = cleaned.map((t) => ({ ...t, at: t.at || nextNow }));
    const nextStore: ConversationMemoryStore = { v: 1, turns: mergeConversationTurns(prev.turns, stamped, MAX_CONVERSATION_TURNS), updatedAt: nextNow };
    const encoded = JSON.stringify(nextStore);

    if (!row) {
      const { error } = await supabase.from("paper_autosaves").insert({ paper_id: paperId, user_id: userId, field_key: CONVERSATION_MEMORY_KEY, draft_text: encoded, submitted: true, updated_at: nextNow });
      if (!error) return nextStore;
      if (error.code === "23505") continue;
      throw new Error(`conversation_memory insert failed: ${error.code ?? error.message}`);
    }

    const { data: updated, error } = await supabase
      .from("paper_autosaves")
      .update({ draft_text: encoded, submitted: true, updated_at: nextNow })
      .eq("paper_id", paperId)
      .eq("field_key", CONVERSATION_MEMORY_KEY)
      .eq("updated_at", row.updated_at)
      .select("paper_id");
    if (error) throw new Error(`conversation_memory update failed: ${error.code ?? error.message}`);
    if (Array.isArray(updated) && updated.length > 0) return nextStore;
  }

  const { data: row } = await supabase.from("paper_autosaves").select("draft_text, updated_at").eq("paper_id", paperId).eq("field_key", CONVERSATION_MEMORY_KEY).maybeSingle();
  const prev = parseConversationMemory(row?.draft_text ?? null);
  const nextNow = monotonicIso(typeof row?.updated_at === "string" ? row.updated_at : null);
  const fallbackStore: ConversationMemoryStore = { v: 1, turns: mergeConversationTurns(prev.turns, cleaned.map((t) => ({ ...t, at: t.at || nextNow })), MAX_CONVERSATION_TURNS), updatedAt: nextNow };
  await supabase.from("paper_autosaves").upsert({ paper_id: paperId, user_id: userId, field_key: CONVERSATION_MEMORY_KEY, draft_text: JSON.stringify(fallbackStore), submitted: true, updated_at: nextNow }, { onConflict: "paper_id,field_key" });
  return fallbackStore;
}
