import type { SupabaseClient } from "@supabase/supabase-js";
import { INTAKE_PAST_KEY } from "@/lib/chat/past-chat";
import { CHAT_LOG_KEY } from "@/lib/coaching/chat-log";
import { FLOW_CHECKS_FORMATTING_KEY } from "@/lib/flow-checks/types";
import {
  buildPaperMemorySnapshot,
  CONVERSATION_MEMORY_KEY,
  ConversationMemoryError,
  formatPaperMemoryBlock,
  MAX_CONVERSATION_TURNS,
  MAX_STORED_TURN_CHARS,
  mergeRawConversationTurns,
  parseConversationMemory,
  parseConversationMemoryForWrite,
  type ConversationMemoryStore,
  type ConversationTurn,
  type MemoryChannel,
  type PaperMemorySnapshot,
} from "@/lib/memory/paper-memory";
import { paperDraftsFromRows } from "@/lib/papers/draft-box";
import {
  overlayFresherLegacyDrafts,
  parseSharedDocument,
  parseSharedDocumentRevisions,
  projectSharedDocumentFromLegacy,
  SHARED_DOCUMENT_FIELD_KEY,
  SHARED_DOCUMENT_REVISIONS_KEY,
  type SharedPaperDocument,
} from "@/lib/papers/shared-document";
import { loadPaperDraftSentences, mergeAutosaveSentenceRecords } from "@/lib/server/papers/draft-sentences-store";
import { PAPER_CONTEXT_FIELD, parseContext, type PaperContext } from "@/lib/stage1/paper-context";

const MAX_CAS_ATTEMPTS = 8;
type AutosaveRow = { field_key: string; draft_text: string; updated_at?: string | null };

export type PreloadedConversationRow = { draft_text: string; updated_at: string } | null;
export { ConversationMemoryError };
export type PreloadedPaperRow = {
  id: string;
  title?: string | null;
  assignment_prompt?: string | null;
  required_length?: string | null;
  citation_style?: string | null;
} | null;
export type PreloadedAssignmentRow = {
  raw_text?: string | null;
  requirements?: unknown;
  story_angle?: unknown;
} | null;

const FLAG_AUTOSAVE_EXACT_KEYS = [
  CONVERSATION_MEMORY_KEY,
  PAPER_CONTEXT_FIELD,
  SHARED_DOCUMENT_FIELD_KEY,
  "loop_session",
  CHAT_LOG_KEY,
  INTAKE_PAST_KEY,
  "stage1:stance_early",
  FLOW_CHECKS_FORMATTING_KEY,
] as const;

const FLAG_AUTOSAVE_OR_FILTER = [
  `field_key.in.(${FLAG_AUTOSAVE_EXACT_KEYS.join(",")})`,
  "field_key.like.draft:%",
].join(",");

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
    flagMode?: boolean;
    disableFlagNarrowing?: boolean;
    maxChars?: number;
    recentCap?: number;
    skipShape?: boolean;
    excludeText?: string | null;
    excludeTurnIds?: readonly string[];
  },
): Promise<{
  snapshot: PaperMemorySnapshot;
  block: string;
  legacyCtx: PaperContext;
  paperRow: PreloadedPaperRow;
  conversationRow: PreloadedConversationRow | undefined;
  sharedDoc: SharedPaperDocument;
  assignmentRow: PreloadedAssignmentRow;
}> {
  const { paperId, userId, query, sectionKey, flagId, flagMode, disableFlagNarrowing, maxChars, recentCap, skipShape, excludeText, excludeTurnIds } = input;
  const isFlag = Boolean(flagId?.trim()) || Boolean(flagMode);
  const useNarrowFlag = isFlag && !disableFlagNarrowing;

  const basePaperQuery = supabase
    .from("papers")
    .select("id, title, assignment_prompt, required_length, citation_style")
    .eq("id", paperId);
  const paperQuery = userId ? basePaperQuery.eq("user_id", userId) : basePaperQuery;

  const rawSavesQuery = supabase
    .from("paper_autosaves")
    .select("field_key, draft_text, updated_at")
    .eq("paper_id", paperId);
  const baseSavesQuery = userId ? rawSavesQuery.eq("user_id", userId) : rawSavesQuery;
  const savesQuery = useNarrowFlag
    ? typeof (baseSavesQuery as { or?: unknown }).or === "function"
      ? (baseSavesQuery as unknown as { or: (expr: string) => typeof baseSavesQuery }).or(FLAG_AUTOSAVE_OR_FILTER)
      : baseSavesQuery.in("field_key", [...FLAG_AUTOSAVE_EXACT_KEYS])
    : baseSavesQuery;

  const [paperRes, assignmentRes, filesRes, intakeRes, savesRes, tableSentences, shapeBlock] = await Promise.all([
    paperQuery.maybeSingle(),
    supabase.from("assignments").select("raw_text, requirements, story_angle").eq("paper_id", paperId).maybeSingle(),
    isFlag ? Promise.resolve({ data: [] }) : supabase.from("assignment_files").select("filename, mime").eq("paper_id", paperId),
    useNarrowFlag ? Promise.resolve({ data: [] }) : supabase.from("intake_answers").select("question_text, answer_text, created_at").eq("paper_id", paperId),
    savesQuery,
    userId && !isFlag ? loadPaperDraftSentences(supabase, { paperId, userId }).catch(() => ({})) : Promise.resolve({}),
    skipShape ? Promise.resolve("") : readShapeBlock(paperId),
  ]);

  let finalSavesRes = savesRes;
  if (useNarrowFlag && savesRes.error) {
    const errObj = savesRes.error as { code?: string | null; message?: string | null };
    console.warn("[paper-memory] narrowed autosave query failed; falling back to unfiltered read", {
      paperId,
      code: errObj.code ?? null,
      message: errObj.message ?? String(savesRes.error),
    });
    const fallbackQuery = supabase
      .from("paper_autosaves")
      .select("field_key, draft_text, updated_at")
      .eq("paper_id", paperId);
    finalSavesRes = await (userId ? fallbackQuery.eq("user_id", userId) : fallbackQuery);
  }
  const savesReadFailed = Boolean(finalSavesRes.error);
  if (savesReadFailed) {
    const errObj = finalSavesRes.error as { code?: string | null; message?: string | null };
    console.error("[paper-memory] autosave read failed", {
      paperId,
      code: errObj.code ?? null,
      message: errObj.message ?? "read error",
    });
  }
  const rawRows = Array.isArray(finalSavesRes.data) ? (finalSavesRes.data as AutosaveRow[]) : [];
  const autosaveRows = rawRows.filter((row) => row.field_key !== "server:ghost_script");
  const byKey = (key: string) => autosaveRows.filter((r) => r.field_key === key)[0] ?? null;
  const sharedRow = byKey(SHARED_DOCUMENT_FIELD_KEY);
  const revisionsRow = byKey(SHARED_DOCUMENT_REVISIONS_KEY);
  const loopRow = byKey("loop_session");
  const convRow = byKey(CONVERSATION_MEMORY_KEY);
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

  const rawPaper = (paperRes.data ?? null) as {
    id?: string | null;
    title?: string | null;
    assignment_prompt?: string | null;
    required_length?: string | null;
    citation_style?: string | null;
  } | null;
  const paperRow: PreloadedPaperRow = rawPaper
    ? {
        id: typeof rawPaper.id === "string" && rawPaper.id ? rawPaper.id : paperId,
        title: rawPaper.title ?? null,
        assignment_prompt: rawPaper.assignment_prompt ?? null,
        required_length: rawPaper.required_length ?? null,
        citation_style: rawPaper.citation_style ?? null,
      }
    : null;
  const conversationRow: PreloadedConversationRow | undefined = savesReadFailed
    ? undefined
    : convRow
      ? typeof convRow.updated_at === "string" && convRow.updated_at.length > 0
        ? { draft_text: convRow.draft_text, updated_at: convRow.updated_at }
        : undefined
      : null;

  const assignmentRow = (assignmentRes.data ?? null) as PreloadedAssignmentRow;
  const snapshot = buildPaperMemorySnapshot({
    paperId,
    paper: rawPaper,
    assignment: assignmentRow,
    assignmentFiles: Array.isArray(filesRes.data) ? (filesRes.data as { filename?: string | null; mime?: string | null }[]) : [],
    intakeAnswers: Array.isArray(intakeRes.data) ? (intakeRes.data as { question_text?: string | null; answer_text?: string | null; created_at?: string | null }[]) : [],
    autosaveRows,
    sharedDoc,
    revisions,
    shapeBlock,
  });
  return {
    snapshot,
    block: formatPaperMemoryBlock(snapshot, { query, sectionKey, flagId, maxChars, recentCap, excludeText, excludeTurnIds }),
    legacyCtx,
    paperRow,
    conversationRow,
    sharedDoc,
    assignmentRow,
  };
}

export async function loadPaperMemoryBlock(
  supabase: SupabaseClient,
  paperId: string,
  opts?: {
    userId?: string | null;
    query?: string | null;
    sectionKey?: string | null;
    flagId?: string | null;
    flagMode?: boolean;
    disableFlagNarrowing?: boolean;
    maxChars?: number;
    recentCap?: number;
    skipShape?: boolean;
    excludeText?: string | null;
    excludeTurnIds?: readonly string[];
  },
): Promise<{
  ctx: PaperContext;
  block: string;
  snapshot: PaperMemorySnapshot;
  paperRow: PreloadedPaperRow;
  conversationRow: PreloadedConversationRow | undefined;
  sharedDoc: SharedPaperDocument;
  assignmentRow: PreloadedAssignmentRow;
}> {
  const { snapshot, block, legacyCtx, paperRow, conversationRow, sharedDoc, assignmentRow } = await loadPaperMemory(
    supabase,
    {
      paperId,
      userId: opts?.userId,
      query: opts?.query,
      sectionKey: opts?.sectionKey,
      flagId: opts?.flagId,
      flagMode: opts?.flagMode,
      disableFlagNarrowing: opts?.disableFlagNarrowing,
      maxChars: opts?.maxChars,
      recentCap: opts?.recentCap,
      skipShape: opts?.skipShape,
      excludeText: opts?.excludeText,
      excludeTurnIds: opts?.excludeTurnIds,
    },
  );
  return { ctx: legacyCtx, block, snapshot, paperRow, conversationRow, sharedDoc, assignmentRow };
}

export async function appendConversationTurns(
  supabase: SupabaseClient,
  input: {
    paperId: string;
    userId: string;
    existingRow?: PreloadedConversationRow;
    turns: readonly { id?: string; who: "student" | "pau"; text: string; channel: MemoryChannel; sectionKey?: string | null; flagId?: string | null; at?: string }[];
  },
): Promise<ConversationMemoryStore> {
  const { paperId, userId, turns, existingRow } = input;
  if (!paperId?.trim() || !userId?.trim()) {
    throw new ConversationMemoryError("write_failed", "conversation_memory write requires paperId and userId", { paperId });
  }

  const prepared: ConversationTurn[] = [];
  for (let slot = 0; slot < turns.length; slot += 1) {
    const t = turns[slot]!;
    if (typeof t.text !== "string" || !t.text.trim()) continue;
    if (t.text.length > MAX_STORED_TURN_CHARS) {
      console.error("[conversation-memory] turn exceeds safe storage size", {
        paperId,
        chars: t.text.length,
        maxChars: MAX_STORED_TURN_CHARS,
      });
      throw new ConversationMemoryError(
        "turn_too_large",
        `conversation_memory turn exceeds safe limit (${t.text.length} > ${MAX_STORED_TURN_CHARS})`,
        { paperId },
      );
    }
    prepared.push({
      id: t.id?.trim() || makeTurnId(t.who, slot),
      who: t.who,
      text: t.text,
      channel: t.channel,
      sectionKey: t.sectionKey ?? null,
      ...(t.flagId?.trim() ? { flagId: t.flagId.trim() } : {}),
      at: t.at ?? "",
    });
  }

  if (!prepared.length) {
    if (existingRow !== undefined) {
      const checked = parseConversationMemoryForWrite(existingRow?.draft_text ?? null);
      if (!checked.ok) {
        console.error("[conversation-memory] corrupt preloaded record", { paperId, reason: checked.reason });
        throw new ConversationMemoryError(
          "corrupt_record",
          `conversation_memory corrupt record (${checked.reason})`,
          { paperId },
        );
      }
      return parseConversationMemory(existingRow?.draft_text ?? null);
    }
    const { data: row, error: readError } = await supabase
      .from("paper_autosaves")
      .select("draft_text")
      .eq("paper_id", paperId)
      .eq("user_id", userId)
      .eq("field_key", CONVERSATION_MEMORY_KEY)
      .maybeSingle();
    if (readError) {
      console.error("[conversation-memory] read failed", {
        paperId,
        code: readError.code ?? null,
        message: readError.message ?? "read error",
      });
      throw new ConversationMemoryError(
        "read_failed",
        `conversation_memory read failed: ${readError.code ?? readError.message}`,
        { paperId, attempts: 1, causeCode: readError.code ?? null, causeMessage: readError.message ?? null },
      );
    }
    const checked = parseConversationMemoryForWrite((row as { draft_text?: string } | null)?.draft_text ?? null);
    if (!checked.ok) {
      console.error("[conversation-memory] corrupt record on read", { paperId, reason: checked.reason });
      throw new ConversationMemoryError(
        "corrupt_record",
        `conversation_memory corrupt record (${checked.reason})`,
        { paperId },
      );
    }
    return parseConversationMemory((row as { draft_text?: string } | null)?.draft_text ?? null);
  }

  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
    let row: { draft_text?: string; updated_at?: string } | null;
    if (attempt === 0 && existingRow !== undefined) {
      row = existingRow;
    } else {
      const { data, error: readError } = await supabase
        .from("paper_autosaves")
        .select("draft_text, updated_at")
        .eq("paper_id", paperId)
        .eq("user_id", userId)
        .eq("field_key", CONVERSATION_MEMORY_KEY)
        .maybeSingle();
      if (readError) {
        console.error("[conversation-memory] read failed", {
          paperId,
          attempt: attempt + 1,
          code: readError.code ?? null,
          message: readError.message ?? "read error",
        });
        throw new ConversationMemoryError(
          "read_failed",
          `conversation_memory read failed: ${readError.code ?? readError.message}`,
          { paperId, attempts: attempt + 1, causeCode: readError.code ?? null, causeMessage: readError.message ?? null },
        );
      }
      row = (data ?? null) as { draft_text?: string; updated_at?: string } | null;
    }

    const parsed = parseConversationMemoryForWrite(row?.draft_text ?? null);
    if (!parsed.ok) {
      console.error("[conversation-memory] corrupt record; refusing overwrite", {
        paperId,
        attempt: attempt + 1,
        reason: parsed.reason,
      });
      throw new ConversationMemoryError(
        "corrupt_record",
        `conversation_memory corrupt record (${parsed.reason}); refusing overwrite`,
        { paperId, attempts: attempt + 1 },
      );
    }

    if (row && (typeof row.updated_at !== "string" || !row.updated_at.trim())) {
      console.error("[conversation-memory] missing updated_at on existing row; refusing unsafe write", {
        paperId,
        attempt: attempt + 1,
      });
      throw new ConversationMemoryError(
        "corrupt_record",
        "conversation_memory row missing updated_at; refusing unsafe write",
        { paperId, attempts: attempt + 1 },
      );
    }

    const nextNow = monotonicIso(typeof row?.updated_at === "string" ? row.updated_at : null);
    const stamped: ConversationTurn[] = prepared.map((t) => ({ ...t, at: t.at || nextNow }));
    const merged = mergeRawConversationTurns(parsed.rawTurns, stamped, MAX_CONVERSATION_TURNS, { keepRepeats: true });
    if (row && merged.addedCount === 0) {
      return parseConversationMemory(row.draft_text ?? null);
    }

    const encoded = JSON.stringify({
      ...parsed.extraFields,
      v: 1 as const,
      turns: merged.turns,
      updatedAt: nextNow,
    });

    if (!row) {
      const { error } = await supabase.from("paper_autosaves").insert({
        paper_id: paperId,
        user_id: userId,
        field_key: CONVERSATION_MEMORY_KEY,
        draft_text: encoded,
        submitted: true,
        updated_at: nextNow,
      });
      if (!error) return parseConversationMemory(encoded);
      if (error.code === "23505") continue;
      console.error("[conversation-memory] insert failed", {
        paperId,
        attempt: attempt + 1,
        code: error.code ?? null,
        message: error.message ?? "insert error",
      });
      throw new ConversationMemoryError(
        "write_failed",
        `conversation_memory insert failed: ${error.code ?? error.message}`,
        { paperId, attempts: attempt + 1, causeCode: error.code ?? null, causeMessage: error.message ?? null },
      );
    }

    const { data: updated, error } = await supabase
      .from("paper_autosaves")
      .update({ draft_text: encoded, submitted: true, updated_at: nextNow })
      .eq("paper_id", paperId)
      .eq("user_id", userId)
      .eq("field_key", CONVERSATION_MEMORY_KEY)
      .eq("updated_at", row.updated_at)
      .select("paper_id");
    if (error) {
      console.error("[conversation-memory] update failed", {
        paperId,
        attempt: attempt + 1,
        code: error.code ?? null,
        message: error.message ?? "update error",
      });
      throw new ConversationMemoryError(
        "write_failed",
        `conversation_memory update failed: ${error.code ?? error.message}`,
        { paperId, attempts: attempt + 1, causeCode: error.code ?? null, causeMessage: error.message ?? null },
      );
    }
    if (Array.isArray(updated) && updated.length > 0) return parseConversationMemory(encoded);
  }

  console.error("[conversation-memory] conflict retries exhausted", {
    paperId,
    attempts: MAX_CAS_ATTEMPTS,
  });
  throw new ConversationMemoryError(
    "conflict_exhausted",
    `conversation_memory conflict retries exhausted after ${MAX_CAS_ATTEMPTS} attempts`,
    { paperId, attempts: MAX_CAS_ATTEMPTS },
  );
}
