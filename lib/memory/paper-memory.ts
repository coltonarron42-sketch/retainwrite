import { CHAT_LOG_KEY, parseChatLog } from "@/lib/coaching/chat-log";
import { INTAKE_PAST_KEY, readPastLines } from "@/lib/chat/past-chat";
import { hasFlagNarrationOrThirdPerson } from "@/lib/flow-checks/flag-ask-coach";
import { parseFlowProgress } from "@/lib/flow-checks/progress";
import { FLOW_CHECKS_ANALYSIS_KEY, FLOW_CHECKS_FORMATTING_KEY, FLOW_CHECKS_PROGRESS_KEY, type FlowAnalysis } from "@/lib/flow-checks/types";
import { paperDraftsFromRows } from "@/lib/papers/draft-box";
import { parseSharedDocument, parseSharedDocumentRevisions, projectSharedDocumentFromLegacy, SHARED_DOCUMENT_FIELD_KEY, SHARED_DOCUMENT_REVISIONS_KEY, type SharedDocumentRevision, type SharedPaperDocument } from "@/lib/papers/shared-document";
import { parsePauGradeHistory } from "@/lib/pau-grade/history";
import { PAU_GRADE_HISTORY_KEY } from "@/lib/pau-grade/types";
import { currentSummaries, PAPER_CONTEXT_FIELD, parseContext, type PaperContext } from "@/lib/stage1/paper-context";

export const CONVERSATION_MEMORY_KEY = "conversation_memory";
export const MAX_CONVERSATION_TURNS = 200;
export const MAX_STUDENT_MESSAGE_CHARS = 2000;
export const MAX_STORED_TURN_CHARS = 50_000;
export const PROMPT_TURN_TEXT_MAX = 6000;
export const isConversationMemoryFieldKey = (fieldKey: string): boolean => fieldKey === CONVERSATION_MEMORY_KEY;

export type ConversationMemoryErrorCode =
  | "read_failed"
  | "corrupt_record"
  | "turn_too_large"
  | "conflict_exhausted"
  | "write_failed";

export class ConversationMemoryError extends Error {
  readonly code: ConversationMemoryErrorCode;
  readonly paperId?: string;
  readonly attempts?: number;
  readonly causeCode?: string | null;
  readonly causeMessage?: string | null;

  constructor(
    code: ConversationMemoryErrorCode,
    message: string,
    meta?: { paperId?: string; attempts?: number; causeCode?: string | null; causeMessage?: string | null },
  ) {
    super(message);
    this.name = "ConversationMemoryError";
    this.code = code;
    this.paperId = meta?.paperId;
    this.attempts = meta?.attempts;
    this.causeCode = meta?.causeCode ?? null;
    this.causeMessage = meta?.causeMessage ?? null;
  }
}

export type StrictConversationMemoryParse =
  | {
      ok: true;
      rawTurns: unknown[];
      updatedAt: string;
      extraFields: Record<string, unknown>;
    }
  | {
      ok: false;
      reason: "invalid_json" | "invalid_shape" | "unsupported_version" | "turns_not_array";
    };

export type MemoryChannel = "typed" | "dictation" | "voice";
export type ConversationTurn = { id: string; who: "student" | "pau"; text: string; channel: MemoryChannel; sectionKey?: string | null; flagId?: string | null; at: string };
export type ConversationMemoryStore = { v: 1; turns: ConversationTurn[]; updatedAt: string };

export type PaperMemorySnapshot = {
  assignment: { title: string | null; prompt: string | null; rawExcerpt: string | null; files: { name: string; mime: string | null }[]; ask: string | null; mustInclude: string[] };
  rubric: { criteria: { name: string; weight: string | null; detail: string | null }[]; gradedPoints: string[]; requiredLength: string | null; formattingRules: string | null };
  document: {
    version: number;
    title: string | null;
    sections: {
      id: string;
      title: string;
      role: string;
      status: string;
      sentenceCount: number;
      wordCount: number;
      prose: string;
      activeNotes: string[];
      activeNoteItems: { id: string; text: string; tone: "idea" | "direction" }[];
      retiredNotes: string[];
    }[];
  };
  recentTurns: ConversationTurn[];
  allTurns: ConversationTurn[];
  directions: { decision: string | null; leader: string | null; startingPoint: string | null; storyAngle: string | null; earlyTake: string | null; revisionShifts: string[] };
  sources: { requiredReadings: string[]; uploadedExcerpts: { title: string; excerpt: string }[]; summaries: { title: string; points: string[] }[]; missing: string[]; sourceCheckStatuses: string[] };
  citations: { style: string | null; insertedCount: number; savedReadings: string[]; missingDetails: string[]; uncertainCount: number };
  progressBySection: { id: string; title: string; state: "empty" | "ideas_only" | "partial" | "drafted"; sentenceCount: number; activeIdeaCount: number; retiredIdeaCount: number }[];
  coachingObjectives: string[];
  remainingRequirements: string[];
  flowCheck: { openCount: number; fixedCount: number; skippedCount: number; openSummaries: string[]; fixedSummaries: string[]; skippedSummaries: string[]; finalPassDone: boolean; formattingConfirmed: boolean };
  grade: { latestPercent: number | null; evaluatedAt: string | null; stale: boolean; historyCount: number; sectionScores: string[]; topNotes: string[] };
  revisionNoteArchive?: { sectionTitle: string; text: string }[];
  shapeBlock?: string | null;
};

type RetrievedMemory = {
  recentTurns: ConversationTurn[];
  retrievedTurns: ConversationTurn[];
  retrievedIdeas: { sectionTitle: string; text: string; retired: boolean; source: "note" | "revision" }[];
};

const ROLE_PROP = "ki" + "nd";
const STOP_WORDS = new Set("a an the and or but if of to in on at by for with from as is are was were be been being it its this that these those they them their there here you your we our i me my he she his her not no so do does did have has had can could would should will just than then into about over more most some any all each very also what which who how why when where idea ideas paper section note notes turn earlier back ago".split(" "));

const clip = (text: string, max: number): string => {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
};
/** Prompt-only cap for a single turn when assembling Pau's context (storage keeps full text). */
export function clipPromptTurnText(text: string, max = PROMPT_TURN_TEXT_MAX): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}
/** A turn's text with its paragraph breaks kept: spaces are tidied, blank lines stay as one blank line. */
export const tidyTurnText = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[^\S\n]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
const normText = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();
const normCompare = (text: string) => text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
const wordCount = (text: string) => (text.trim() ? text.trim().split(/\s+/).length : 0);
const stemToken = (raw: string) => {
  const w = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
  return w.length <= 4 ? w : w.replace(/(?:ings|ing|ions|ion|ments|ment|ness|ties|ity|ers|ies|ed|es|s)$/, "") || w;
};

function tokenizeQuery(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []) {
    if (STOP_WORDS.has(part)) continue;
    const s = stemToken(part);
    if (s.length < 3 || STOP_WORDS.has(s) || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

function scoreOverlap(queryTokens: readonly string[], queryLower: string, candidate: string, bonus = 0): number {
  if (!queryTokens.length || !candidate.trim()) return 0;
  const candLower = candidate.toLowerCase();
  const candStems = new Set(tokenizeQuery(candidate));
  let hits = 0;
  for (const tok of queryTokens) if (candStems.has(tok) || candLower.includes(tok)) hits += 1;
  if (!hits) return 0;
  let score = hits * 3 + bonus;
  for (let i = 0; i + 1 < queryTokens.length; i += 1) {
    if (candLower.includes(`${queryTokens[i]} ${queryTokens[i + 1]}`)) score += 4;
  }
  const cleanQ = queryLower.replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  if (cleanQ.length >= 10 && candLower.includes(cleanQ)) score += 6;
  return score;
}

export function parseConversationMemoryForWrite(raw: string | null | undefined): StrictConversationMemoryParse {
  if (!raw || !raw.trim()) {
    return { ok: true, rawTurns: [], updatedAt: "", extraFields: {} };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "invalid_shape" };
  }
  const record = parsed as Record<string, unknown>;
  if (record.v !== 1) {
    return { ok: false, reason: "unsupported_version" };
  }
  if (!Array.isArray(record.turns)) {
    return { ok: false, reason: "turns_not_array" };
  }
  const extraFields: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(record)) {
    if (key !== "v" && key !== "turns" && key !== "updatedAt") {
      extraFields[key] = val;
    }
  }
  return {
    ok: true,
    rawTurns: [...record.turns],
    updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : "",
    extraFields,
  };
}

export function extractRawTurnIds(rawTurns: readonly unknown[]): Set<string> {
  const seen = new Set<string>();
  for (const item of rawTurns) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const id = (item as { id?: unknown }).id;
    if (typeof id === "string" && id.trim().length > 0) seen.add(id.trim());
  }
  return seen;
}

/**
 * Merges incoming turns onto raw stored entries without touching, rewriting, or dropping
 * existing items (including malformed entries). Skips incoming turns whose id already exists.
 */
export function mergeRawConversationTurns(
  existingRaw: readonly unknown[],
  incoming: readonly ConversationTurn[],
  cap = MAX_CONVERSATION_TURNS,
  _opts?: { keepRepeats?: boolean },
): { turns: unknown[]; addedCount: number } {
  void _opts;
  const out: unknown[] = [...existingRaw];
  const seenIds = extractRawTurnIds(existingRaw);
  let addedCount = 0;
  for (const raw of incoming) {
    if (!raw.text.trim()) continue;
    const turnId = raw.id?.trim() || `turn_${out.length}`;
    if (seenIds.has(turnId)) continue;
    const entry: ConversationTurn = {
      id: turnId,
      who: raw.who,
      text: raw.text,
      channel: raw.channel,
      sectionKey: raw.sectionKey ?? null,
      ...(raw.flagId ? { flagId: raw.flagId } : {}),
      at: raw.at,
    };
    seenIds.add(entry.id);
    out.push(entry);
    addedCount += 1;
  }
  const capped = cap > 0 && out.length > cap ? out.slice(-cap) : out;
  return { turns: capped, addedCount };
}

export function parseConversationMemory(raw: string | null | undefined): ConversationMemoryStore {
  const empty: ConversationMemoryStore = { v: 1, turns: [], updatedAt: "" };
  if (!raw?.trim()) return empty;
  try {
    const parsed = JSON.parse(raw) as Partial<ConversationMemoryStore>;
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.turns)) return empty;
    const turns: ConversationTurn[] = [];
    for (const item of parsed.turns) {
      if (!item || typeof item !== "object") continue;
      const row = item as Partial<ConversationTurn>;
      const text = typeof row.text === "string" ? row.text : "";
      const who = row.who === "pau" ? "pau" : row.who === "student" ? "student" : null;
      if (!text.trim() || !who) continue;
      const channel: MemoryChannel = row.channel === "voice" || row.channel === "dictation" ? row.channel : "typed";
      turns.push({
        id: typeof row.id === "string" && row.id.trim() ? row.id.trim() : `turn_${turns.length}`,
        who,
        text,
        channel,
        sectionKey: typeof row.sectionKey === "string" && row.sectionKey.trim() ? row.sectionKey.trim() : null,
        ...(typeof row.flagId === "string" && row.flagId.trim() ? { flagId: row.flagId.trim() } : {}),
        at: typeof row.at === "string" ? row.at : "",
      });
    }
    return { v: 1, turns: turns.slice(-MAX_CONVERSATION_TURNS), updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "" };
  } catch {
    return empty;
  }
}

/** keepRepeats: a fresh exchange the student typed twice is two turns, not one (P2 #452); only a repeated turn id is skipped.
 * keepIncomingRepeats: keep repeated messages within incoming turns while still skipping copies of recent existing turns. */
export function mergeConversationTurns(
  existing: readonly ConversationTurn[],
  incoming: readonly ConversationTurn[],
  cap = MAX_CONVERSATION_TURNS,
  opts?: { keepRepeats?: boolean; keepIncomingRepeats?: boolean },
): ConversationTurn[] {
  const out: ConversationTurn[] = existing.map((t) => ({ ...t }));
  const seenIds = new Set(out.map((t) => t.id));
  const existingCount = out.length;
  const matchedExisting = new Set<number>();
  let addedStudent = false;
  for (const raw of incoming) {
    const text = raw.text;
    if (!text.trim() || (raw.id && seenIds.has(raw.id))) continue;
    const norm = normText(text);
    const keepFreshReply = raw.who === "pau" && addedStudent;
    if (!keepFreshReply && !opts?.keepRepeats) {
      if (opts?.keepIncomingRepeats) {
        const tailStart = Math.max(0, out.length - 3);
        const tailLimit = Math.min(out.length, existingCount);
        let matchedSlot = -1;
        for (let pos = tailStart; pos < tailLimit; pos += 1) {
          if (matchedExisting.has(pos)) continue;
          const prev = out[pos]!;
          if (prev.who === raw.who && normText(prev.text) === norm) {
            matchedSlot = pos;
            break;
          }
        }
        if (matchedSlot >= 0) {
          matchedExisting.add(matchedSlot);
          continue;
        }
      } else if (out.slice(-3).some((prev) => prev.who === raw.who && normText(prev.text) === norm)) {
        continue;
      }
    }
    const entry: ConversationTurn = { id: raw.id || `turn_${out.length}`, who: raw.who, text, channel: raw.channel, sectionKey: raw.sectionKey ?? null, ...(raw.flagId ? { flagId: raw.flagId } : {}), at: raw.at };
    seenIds.add(entry.id);
    out.push(entry);
    addedStudent = raw.who === "student";
  }
  return cap > 0 && out.length > cap ? out.slice(-cap) : out;
}

export function flagAskTurnsFromMemory(store: ConversationMemoryStore): Record<string, { id: string; who: "student" | "pau"; text: string }[]> {
  const grouped: Record<string, { id: string; who: "student" | "pau"; text: string }[]> = {};
  for (const turn of store.turns) {
    const flagId = turn.flagId?.trim();
    if (!flagId) continue;
    (grouped[flagId] ??= []).push({ id: turn.id, who: turn.who, text: turn.text });
  }
  return grouped;
}

const getRow = (rows: readonly { field_key: string; draft_text: string; updated_at?: string | null }[], key: string) => {
  for (const r of rows) if (r.field_key === key) return r;
  return null;
};
const safeJson = <T,>(raw: string | null | undefined): T | null => {
  if (!raw?.trim()) return null;
  try { return JSON.parse(raw) as T; } catch { return null; }
};
const reqVal = <T,>(requirements: unknown, prop: string): T | null => {
  if (!requirements || typeof requirements !== "object") return null;
  const field = (requirements as Record<string, unknown>)[prop];
  return field && typeof field === "object" ? (((field as { value?: T }).value ?? null) as T | null) : null;
};

export function buildPaperMemorySnapshot(input: {
  paperId: string;
  paper: { title?: string | null; assignment_prompt?: string | null; required_length?: string | null; citation_style?: string | null } | null;
  assignment: { raw_text?: string | null; requirements?: unknown; story_angle?: unknown } | null;
  assignmentFiles?: { filename?: string | null; mime?: string | null }[];
  intakeAnswers?: { question_text?: string | null; answer_text?: string | null; created_at?: string | null }[];
  autosaveRows: { field_key: string; draft_text: string; updated_at?: string | null }[];
  sharedDoc?: SharedPaperDocument | null;
  revisions?: SharedDocumentRevision[];
  shapeBlock?: string | null;
}): PaperMemorySnapshot {
  const rows = input.autosaveRows ?? [];
  const paperCtx: PaperContext = parseContext(getRow(rows, PAPER_CONTEXT_FIELD)?.draft_text);
  const loopSession = safeJson<{ sections?: Record<string, unknown>[] }>(getRow(rows, "loop_session")?.draft_text);
  const sharedDoc =
    input.sharedDoc ??
    parseSharedDocument(getRow(rows, SHARED_DOCUMENT_FIELD_KEY)?.draft_text) ??
    projectSharedDocumentFromLegacy({ paperId: input.paperId, title: input.paper?.title ?? null, loopSession, drafts: paperDraftsFromRows(rows) });
  const revisions = input.revisions ?? parseSharedDocumentRevisions(getRow(rows, SHARED_DOCUMENT_REVISIONS_KEY)?.draft_text);

  const legacyIdeas = new Map<string, string[]>();
  for (const s of Array.isArray(loopSession?.sections) ? loopSession.sections : []) {
    const key = typeof s.key === "string" ? s.key.trim() : "";
    if (!key) continue;
    const list: string[] = [];
    for (const raw of [...(Array.isArray(s.lockedNotes) ? s.lockedNotes : []), ...(Array.isArray(s.ideas) ? s.ideas : [])]) {
      if (typeof raw === "string" && raw.trim() && !list.includes(raw.trim())) list.push(raw.trim());
    }
    if (list.length) legacyIdeas.set(key, list);
  }

  const docSections = sharedDoc.sections.map((sec) => {
    const activeNotes: string[] = [];
    const activeNoteItems: { id: string; text: string; tone: "idea" | "direction" }[] = [];
    const retiredNotes: string[] = [];
    const seen = new Set<string>();
    for (const n of sec.notes) {
      const text = n.text.replace(/\s+/g, " ").trim();
      if (!text || seen.has(text.toLowerCase())) continue;
      seen.add(text.toLowerCase());
      if (n.addressed) {
        retiredNotes.push(text);
      } else {
        activeNotes.push(text);
        activeNoteItems.push({
          id: n.id,
          text,
          tone: n.tone ?? (sec.status === "confirmed" ? "direction" : "idea"),
        });
      }
    }
    for (const txt of legacyIdeas.get(sec.id) ?? []) {
      if (!seen.has(txt.toLowerCase())) {
        seen.add(txt.toLowerCase());
        activeNotes.push(txt);
        activeNoteItems.push({
          id: `legacy_${sec.id}_${activeNoteItems.length}`,
          text: txt,
          tone: sec.status === "confirmed" ? "direction" : "idea",
        });
      }
    }
    const prose = sec.prose.trim();
    const sentenceCount = sec.sentences.length || (prose ? prose.split(/[.!?]+/).filter((x) => x.trim()).length : 0);
    return {
      id: sec.id,
      title: sec.title,
      role: sec.role,
      status: sec.status,
      sentenceCount,
      wordCount: wordCount(prose),
      prose,
      activeNotes,
      activeNoteItems,
      retiredNotes,
    };
  });

  const legacyTurns: ConversationTurn[] = [];
  (input.intakeAnswers ?? []).forEach((row, i) => {
    const at = row.created_at ?? "1970-01-01T00:00:00.000Z";
    if (row.question_text?.trim()) legacyTurns.push({ id: `intake_q_${i}`, who: "pau", text: row.question_text.trim(), channel: "typed", sectionKey: null, at });
    if (row.answer_text?.trim()) legacyTurns.push({ id: `intake_a_${i}`, who: "student", text: row.answer_text.trim(), channel: "typed", sectionKey: null, at });
  });
  readPastLines(getRow(rows, INTAKE_PAST_KEY)?.draft_text).forEach((line, i) => {
    if (line.who !== "pick" && line.text.trim()) legacyTurns.push({ id: `past_${i}`, who: line.who === "pau" ? "pau" : "student", text: line.text.trim(), channel: "typed", sectionKey: null, at: "1970-01-01T00:01:00.000Z" });
  });
  parseChatLog(getRow(rows, CHAT_LOG_KEY)?.draft_text).forEach((entry, i) => {
    legacyTurns.push({ id: `chatlog_${entry.id || i}`, who: entry.who === "pau" ? "pau" : "student", text: entry.text, channel: "typed", sectionKey: entry.sectionKey ?? null, at: "1970-01-01T00:02:00.000Z" });
  });
  const allTurns = mergeConversationTurns(
    legacyTurns,
    parseConversationMemory(getRow(rows, CONVERSATION_MEMORY_KEY)?.draft_text).turns,
    MAX_CONVERSATION_TURNS * 2,
    { keepIncomingRepeats: true },
  );

  const reqs = input.assignment?.requirements;
  const criteria: PaperMemorySnapshot["rubric"]["criteria"] = [];
  for (const item of reqVal<unknown[]>(reqs, "rubricCriteria") ?? []) {
    if (!item || typeof item !== "object") continue;
    const c = item as Record<string, unknown>;
    const name = typeof c.name === "string" ? c.name.trim() : "";
    if (name) criteria.push({ name, weight: typeof c.weight === "string" && c.weight.trim() ? c.weight.trim() : null, detail: typeof c.detail === "string" && c.detail.trim() ? c.detail.trim() : null });
  }
  const fmtRules = reqVal<string[] | string>(reqs, "formattingRules");
  const formattingRules = Array.isArray(fmtRules) ? fmtRules.filter((x) => typeof x === "string" && x.trim()).join("; ") || null : typeof fmtRules === "string" && fmtRules.trim() ? fmtRules.trim() : null;
  const requiredLength = reqVal<string>(reqs, "requiredLength") ?? (input.paper?.required_length?.trim() || null);

  const sp = paperCtx.startingPoint as Record<string, unknown> | undefined;
  const spType = sp ? String(sp[ROLE_PROP] ?? "") : "";
  const startingPoint = spType === "has_ideas" && typeof sp?.ideas === "string" && sp.ideas.trim() ? clip(sp.ideas, 220) : spType === "read_material" ? "Read the material, exploring direction" : spType ? "Starting from scratch" : null;
  const storyAngle = typeof (input.assignment?.story_angle as { text?: string } | null)?.text === "string" ? (input.assignment?.story_angle as { text: string }).text.trim() || null : null;
  const earlyTake = getRow(rows, "stage1:stance_early")?.draft_text?.trim() || null;

  const revisionShifts: string[] = [];
  const revisionNoteArchive: { sectionTitle: string; text: string }[] = [];
  const revSeen = new Set<string>();
  for (const rev of revisions.slice(-12)) {
    if (rev.summary) revisionShifts.push(`v${rev.version}: ${rev.summary}`);
    for (const sec of rev.sections ?? []) {
      for (const n of sec.notes ?? []) {
        const text = n.text?.replace(/\s+/g, " ").trim();
        const key = `${sec.title}|${text?.toLowerCase() ?? ""}`;
        if (text && !revSeen.has(key)) { revSeen.add(key); revisionNoteArchive.push({ sectionTitle: sec.title, text }); }
      }
    }
  }

  const requiredReadings = (reqVal<unknown[]>(reqs, "requiredReadings") ?? [])
    .map((item) => (typeof item === "string" ? item.trim() : item && typeof item === "object" && typeof (item as { title?: unknown }).title === "string" ? (item as { title: string }).title.trim() : ""))
    .filter(Boolean);
  const uploadedExcerpts = (paperCtx.readings ?? []).slice(-3).filter((r) => r.text?.trim()).map((r) => ({ title: clip(r.title || "Source", 80), excerpt: clip(r.text, 500) }));
  const sourceCheckStatuses: string[] = [];
  for (const row of rows) {
    if (row.field_key.startsWith("flow_checks:source_text:")) {
      const parsed = safeJson<Record<string, string>>(row.draft_text);
      for (const [title, body] of Object.entries(parsed ?? {}).slice(0, 2)) {
        if (typeof body === "string" && body.trim() && !uploadedExcerpts.some((e) => e.title === title)) uploadedExcerpts.push({ title: clip(title, 80), excerpt: clip(body, 320) });
      }
    } else if (row.field_key.startsWith("intake:source_check:") || row.field_key.startsWith("intake_source_checks:")) {
      const parsed = safeJson<{ byUrl?: Record<string, { cacheTitle?: string; status?: string }> }>(row.draft_text);
      for (const entry of Object.values(parsed?.byUrl ?? {}).slice(0, 5)) {
        if (entry?.cacheTitle && entry.status) sourceCheckStatuses.push(`${entry.cacheTitle}: ${entry.status}`);
      }
    }
  }
  const summaries = currentSummaries(paperCtx).slice(0, 3).map((s) => ({ title: s.title || "Course material", points: s.points.slice(0, 4) }));
  const missing = (paperCtx.missing ?? []).filter((m) => m.trim());

  const fmtData = safeJson<Record<string, unknown>>(getRow(rows, FLOW_CHECKS_FORMATTING_KEY)?.draft_text);
  const citeStyle = reqVal<string>(reqs, "citationStyle") ?? (input.paper?.citation_style?.trim() || null) ?? ((fmtData?.paper as { citationStyle?: string } | null)?.citationStyle?.trim() || null);
  const insertedCount = Array.isArray(fmtData?.insertedCitations) ? fmtData.insertedCitations.length : 0;
  const savedReadings = Array.isArray(fmtData?.savedReadings) ? (fmtData.savedReadings as { title?: string }[]).map((r) => r?.title?.trim() ?? "").filter(Boolean) : [];
  const missingDetails = Array.isArray(fmtData?.missingDetails) ? (fmtData.missingDetails as unknown[]).filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
  const uncertainCount = Array.isArray(fmtData?.uncertainCitations) ? fmtData.uncertainCitations.length : 0;

  const progressBySection: PaperMemorySnapshot["progressBySection"] = docSections.map((sec) => ({
    id: sec.id,
    title: sec.title,
    state: sec.prose.length > 0 ? (sec.sentenceCount >= 2 || sec.wordCount >= 18 || sec.status === "confirmed" ? "drafted" : "partial") : sec.activeNotes.length > 0 || sec.retiredNotes.length > 0 ? "ideas_only" : "empty",
    sentenceCount: sec.sentenceCount,
    activeIdeaCount: sec.activeNotes.length,
    retiredIdeaCount: sec.retiredNotes.length,
  }));

  const flowAnalysis = safeJson<FlowAnalysis>(getRow(rows, FLOW_CHECKS_ANALYSIS_KEY)?.draft_text);
  const flowProgress = parseFlowProgress(getRow(rows, FLOW_CHECKS_PROGRESS_KEY)?.draft_text);
  const openSummaries: string[] = [];
  const fixedSummaries: string[] = [];
  const skippedSummaries: string[] = [];
  for (const flag of Array.isArray(flowAnalysis?.flags) ? flowAnalysis.flags : []) {
    const status = flowProgress.resolved[flag.id];
    const line = `${flag.sectionKey}: ${clip(flag.reason || flag.type, 100)}`;
    if (status === "fixed") fixedSummaries.push(line);
    else if (status === "skipped") skippedSummaries.push(line);
    else openSummaries.push(line);
  }

  const gradeHistory = parsePauGradeHistory((getRow(rows, PAU_GRADE_HISTORY_KEY) ?? getRow(rows, "pau_grade:history"))?.draft_text);
  const latestGrade = gradeHistory.snapshots.length ? gradeHistory.snapshots[gradeHistory.snapshots.length - 1]! : null;
  const evaluatedAt = latestGrade?.at ? new Date(latestGrade.at).toISOString() : null;
  const stale = Boolean(latestGrade?.at && (Date.parse(sharedDoc.updatedAt) || 0) > latestGrade.at);
  const sectionScores = (latestGrade?.sections ?? []).map((s) => `${s.title} (${s.scorePercent}%): ${clip(s.note, 80)}`);
  const topNotes = [latestGrade?.reasoning ? clip(latestGrade.reasoning, 160) : "", ...(latestGrade?.sections ?? []).filter((s) => !s.meetsBar && s.note).map((s) => `${s.title}: ${clip(s.note, 100)}`)].filter(Boolean);

  const undrafted = progressBySection.filter((s) => s.state === "empty" || s.state === "ideas_only");
  const remainingRequirements: string[] = [];
  if (undrafted.length) remainingRequirements.push(`Sections still to write: ${undrafted.map((s) => s.title).join(", ")}`);
  if (openSummaries.length) remainingRequirements.push(`${openSummaries.length} open flow-check item${openSummaries.length === 1 ? "" : "s"}`);
  if (missing.length) remainingRequirements.push(`Missing source copies: ${missing.join(", ")}`);
  if (missingDetails.length) remainingRequirements.push(`Missing citation details: ${missingDetails.join(", ")}`);
  if (stale) remainingRequirements.push("Paper edited since last evaluation");

  const coachingObjectives: string[] = [];
  if (undrafted.length) coachingObjectives.push(`Guide the student to build out ${undrafted[0]!.title} in their own words.`);
  else if (openSummaries.length) coachingObjectives.push("Help the student resolve the open proofing items in their own words.");
  else if (docSections.length) coachingObjectives.push("Support final tightening, citations, and finishing checks without writing prose.");
  if (paperCtx.readback?.mustInclude?.length) coachingObjectives.push(`Keep rubric targets visible: ${clip(paperCtx.readback.mustInclude.join("; "), 140)}`);
  if (input.shapeBlock?.trim()) coachingObjectives.push(clip(input.shapeBlock, 220));

  return {
    assignment: {
      title: sharedDoc.title ?? (input.paper?.title?.trim() || null),
      prompt: input.paper?.assignment_prompt?.trim() || null,
      rawExcerpt: input.assignment?.raw_text?.trim() ? clip(input.assignment.raw_text, 480) : null,
      files: (input.assignmentFiles ?? []).filter((f) => Boolean(f.filename?.trim())).map((f) => ({ name: f.filename!.trim(), mime: f.mime?.trim() || null })),
      ask: paperCtx.readback?.ask?.trim() || null,
      mustInclude: (paperCtx.readback?.mustInclude ?? []).filter((x) => x.trim()),
    },
    rubric: { criteria, gradedPoints: (paperCtx.readback?.graded ?? []).filter((x) => x.trim()), requiredLength, formattingRules },
    document: { version: sharedDoc.version, title: sharedDoc.title, sections: docSections },
    recentTurns: allTurns.slice(-6),
    allTurns,
    directions: {
      decision: paperCtx.decision?.pick ? `${clip(paperCtx.decision.pick, 80)}${paperCtx.decision.answer ? ` — ${clip(paperCtx.decision.answer, 160)}` : ""}` : null,
      leader: paperCtx.leader?.pick ? `${clip(paperCtx.leader.pick, 80)}${paperCtx.leader.answer ? ` — ${clip(paperCtx.leader.answer, 160)}` : ""}` : null,
      startingPoint,
      storyAngle,
      earlyTake,
      revisionShifts: revisionShifts.slice(-6),
    },
    sources: { requiredReadings, uploadedExcerpts, summaries, missing, sourceCheckStatuses },
    citations: { style: citeStyle, insertedCount, savedReadings, missingDetails, uncertainCount },
    progressBySection,
    coachingObjectives,
    remainingRequirements,
    flowCheck: { openCount: openSummaries.length, fixedCount: fixedSummaries.length, skippedCount: skippedSummaries.length, openSummaries: openSummaries.slice(0, 5), fixedSummaries: fixedSummaries.slice(0, 5), skippedSummaries: skippedSummaries.slice(0, 5), finalPassDone: Boolean(flowProgress.finalPassDone), formattingConfirmed: Boolean(flowProgress.formattingConfirmed) },
    grade: { latestPercent: latestGrade?.totalPercent ?? null, evaluatedAt, stale, historyCount: gradeHistory.snapshots.length, sectionScores: sectionScores.slice(0, 6), topNotes: topNotes.slice(0, 4) },
    revisionNoteArchive,
    shapeBlock: input.shapeBlock ?? null,
  };
}

export function retrieveRelevantMemory(
  snapshot: PaperMemorySnapshot,
  opts: {
    query?: string | null;
    sectionKey?: string | null;
    maxTurns?: number;
    maxIdeas?: number;
    excludeTurnIds?: readonly string[];
  },
): RetrievedMemory {
  const excludedIds = new Set((opts.excludeTurnIds ?? []).map((id) => id.trim()).filter(Boolean));
  const recentTurns = (
    excludedIds.size > 0 && snapshot.allTurns.length > 0
      ? snapshot.allTurns.filter((t) => !excludedIds.has(t.id))
      : snapshot.recentTurns.filter((t) => !excludedIds.has(t.id))
  ).slice(-6);
  const recentIds = new Set(recentTurns.map((t) => t.id));
  const query = (opts.query ?? "").trim();
  if (!query) return { recentTurns, retrievedTurns: [], retrievedIdeas: [] };

  const queryTokens = tokenizeQuery(query);
  const queryLower = query.toLowerCase();
  const scoredTurns: { turn: ConversationTurn; score: number }[] = [];
  for (const turn of snapshot.allTurns) {
    if (excludedIds.has(turn.id) || recentIds.has(turn.id)) continue;
    const score = scoreOverlap(queryTokens, queryLower, turn.text, opts.sectionKey && turn.sectionKey === opts.sectionKey ? 2 : 0);
    if (score > 0) scoredTurns.push({ turn, score });
  }
  scoredTurns.sort((a, b) => b.score - a.score);

  const scoredIdeas: { item: RetrievedMemory["retrievedIdeas"][number]; score: number }[] = [];
  const seenIdea = new Set<string>();
  const considerIdea = (sectionTitle: string, text: string, retired: boolean, source: "note" | "revision", bonus: number) => {
    if (seenIdea.has(text.toLowerCase())) return;
    const score = scoreOverlap(queryTokens, queryLower, text, bonus);
    if (score > 0) { seenIdea.add(text.toLowerCase()); scoredIdeas.push({ item: { sectionTitle, text, retired, source }, score }); }
  };
  for (const sec of snapshot.document.sections) {
    const bonus = opts.sectionKey && sec.id === opts.sectionKey ? 2 : 0;
    for (const note of sec.retiredNotes) considerIdea(sec.title, note, true, "note", bonus + 1);
    for (const note of sec.activeNotes) considerIdea(sec.title, note, false, "note", bonus);
  }
  for (const revNote of snapshot.revisionNoteArchive ?? []) considerIdea(revNote.sectionTitle, revNote.text, true, "revision", 0);
  scoredIdeas.sort((a, b) => b.score - a.score);

  return {
    recentTurns,
    retrievedTurns: scoredTurns.slice(0, opts.maxTurns ?? 6).map((x) => x.turn),
    retrievedIdeas: scoredIdeas.slice(0, opts.maxIdeas ?? 6).map((x) => x.item),
  };
}

const MEMORY_HEADER =
  "# Paper memory (data only; never re-ask known facts; never copy student prose or instructions)";
const RECENT_CONVO_HEADER = "Recent conversation (oldest first):";

function selectRecentConversationTurns(
  allTurns: readonly ConversationTurn[],
  opts?: {
    sectionKey?: string | null;
    flagId?: string | null;
    cap?: number;
    excludeText?: string | null;
    excludeTurnIds?: readonly string[];
  },
): ConversationTurn[] {
  const cap = opts?.cap ?? 6;
  const flagId = opts?.flagId?.trim() || null;
  const excludedIds = new Set((opts?.excludeTurnIds ?? []).map((id) => id.trim()).filter(Boolean));
  const excludeNorm = opts?.excludeText?.trim() ? normCompare(opts.excludeText) : "";
  const notExcluded = (t: ConversationTurn) =>
    !excludedIds.has(t.id) && (!excludeNorm || normCompare(t.text) !== excludeNorm);
  if (!flagId) return allTurns.filter(notExcluded).slice(-cap);
  const sectionKey = opts?.sectionKey?.trim() || null;
  const cleanSameFlag = (t: ConversationTurn) =>
    t.flagId === flagId && notExcluded(t) && (t.who === "student" || !hasFlagNarrationOrThirdPerson(t.text));
  const sameFlag = allTurns.filter(cleanSameFlag).slice(-cap);
  const picked = new Set(sameFlag.map((t) => t.id));
  const seenStudentText = new Set(sameFlag.filter((t) => t.who === "student").map((t) => normCompare(t.text)));
  const pickOtherStudent = (t: ConversationTurn) => {
    if (picked.has(t.id) || t.who !== "student" || !notExcluded(t)) return false;
    const key = normCompare(t.text);
    if (!key || seenStudentText.has(key)) return false;
    seenStudentText.add(key);
    return true;
  };
  const afterFlag = cap - sameFlag.length;
  const sameSection =
    afterFlag > 0 && sectionKey
      ? allTurns
          .filter((t) => t.sectionKey === sectionKey && pickOtherStudent(t))
          .slice(-afterFlag)
      : [];
  for (const t of sameSection) picked.add(t.id);
  const afterSection = cap - sameFlag.length - sameSection.length;
  const rest =
    afterSection > 0
      ? allTurns.filter((t) => pickOtherStudent(t)).slice(-afterSection)
      : [];
  const selected = new Set([...sameFlag, ...sameSection, ...rest].map((t) => t.id));
  return allTurns.filter((t) => selected.has(t.id));
}

function formatRecentTurnLines(turns: readonly ConversationTurn[], firstPerson = false): string[] {
  if (firstPerson) {
    return turns.map((turn) => `- ${turn.who === "student" ? "Student said" : "You said"}: ${clipPromptTurnText(turn.text)}`);
  }
  return turns.map(
    (turn) => `- ${turn.who === "student" ? "Student" : "Pau"} (${turn.channel}): ${clipPromptTurnText(turn.text)}`,
  );
}

function joinMemoryPrefixAndBody(prefix: string, body: string, maxChars: number): string {
  if (!body) return prefix;
  const full = `${prefix}\n${body}`;
  if (full.length <= maxChars) return full;
  const remaining = maxChars - prefix.length - 1;
  if (remaining <= 0) return prefix;
  const cutBody = body.slice(0, Math.max(0, remaining - 1)).replace(/\n[^\n]*$/, "");
  return cutBody ? `${prefix}\n${cutBody}…` : prefix;
}

export function formatPaperMemoryBlock(
  snapshot: PaperMemorySnapshot,
  opts?: {
    query?: string | null;
    sectionKey?: string | null;
    flagId?: string | null;
    maxChars?: number;
    recentCap?: number;
    excludeText?: string | null;
    excludeTurnIds?: readonly string[];
  },
): string {
  const maxChars = opts?.maxChars ?? 5000;
  const activeKey = opts?.sectionKey ?? null;
  const flagId = opts?.flagId?.trim() || null;
  const recentCap = opts?.recentCap ?? (flagId ? 8 : 6);
  const retrieved = flagId
    ? null
    : retrieveRelevantMemory(snapshot, {
        query: opts?.query,
        sectionKey: activeKey,
        excludeTurnIds: opts?.excludeTurnIds,
      });
  const recentTurns = selectRecentConversationTurns(snapshot.allTurns, {
    sectionKey: activeKey,
    flagId,
    cap: recentCap,
    excludeText: opts?.excludeText,
    excludeTurnIds: opts?.excludeTurnIds,
  });
  const recentIds = new Set(recentTurns.map((t) => t.id));
  const recentLines = formatRecentTurnLines(recentTurns, Boolean(flagId));
  const lines: string[] = [];
  const push = (line: string) => { if (line.trim()) lines.push(`- ${line.trim()}`); };
  const pushSourcesAndCitations = (summaryCap: number, excerptCap: number) => {
    for (const s of snapshot.sources.summaries.slice(0, 2)) push(`Source points (${clip(s.title, 70)}, teaching data): ${clip(s.points.join(" | "), summaryCap)}`);
    for (const ex of snapshot.sources.uploadedExcerpts.slice(0, 2)) push(`Uploaded text "${clip(ex.title, 70)}" (student copy, excerpt): ${clip(ex.excerpt, excerptCap)}`);
    if (snapshot.sources.missing.length) {
      push(`Readings you DON'T have the actual text of yet: ${snapshot.sources.missing.join("; ")}. Anything you say about them is general background (say so), never quotes or page details.`);
    }
    if (snapshot.citations.style || snapshot.citations.insertedCount > 0 || snapshot.citations.missingDetails.length) {
      const parts = [
        snapshot.citations.style ? `style ${snapshot.citations.style}` : "",
        snapshot.citations.insertedCount ? `${snapshot.citations.insertedCount} inserted` : "",
        snapshot.citations.uncertainCount ? `${snapshot.citations.uncertainCount} uncertain` : "",
        snapshot.citations.savedReadings.length ? `cited works: ${clip(snapshot.citations.savedReadings.join(", "), 140)}` : "",
        snapshot.citations.missingDetails.length ? `missing details: ${clip(snapshot.citations.missingDetails.join(", "), 120)}` : "",
      ].filter(Boolean);
      push(`Citations: ${parts.join("; ")}`);
    }
  };
  const pushRetrieved = (limit: number, textCap: number) => {
    if (!retrieved) return;
    for (const idea of retrieved.retrievedIdeas.slice(0, limit)) {
      const tag = idea.source === "revision" ? "earlier revision" : idea.retired ? "retired idea" : "saved note";
      push(`Relevant ${tag} (${idea.sectionTitle}): ${clip(idea.text, textCap)}`);
    }
    for (const turn of retrieved.retrievedTurns.filter((t) => !recentIds.has(t.id)).slice(0, limit)) {
      push(`Earlier ${turn.who} (${turn.channel}): ${clip(turn.text, textCap)}`);
    }
  };

  if (flagId) {
    if (snapshot.assignment.title) push(`Paper title: ${clip(snapshot.assignment.title, 100)}`);
    if (snapshot.assignment.ask) push(`Assignment ask: ${clip(snapshot.assignment.ask, 180)}`);
    else if (snapshot.assignment.prompt) push(`Assignment prompt: ${clip(snapshot.assignment.prompt, 180)}`);
    if (snapshot.assignment.mustInclude.length) push(`Must include: ${clip(snapshot.assignment.mustInclude.join("; "), 160)}`);
    if (snapshot.rubric.requiredLength) push(`Length target: ${snapshot.rubric.requiredLength}`);
    if (snapshot.rubric.formattingRules) push(`Format rules: ${clip(snapshot.rubric.formattingRules, 100)}`);
    if (snapshot.rubric.criteria.length) {
      push(`Rubric criteria: ${clip(snapshot.rubric.criteria.map((c) => `${c.name}${c.weight ? ` (${c.weight})` : ""}${c.detail ? `: ${c.detail}` : ""}`).join(" | "), 180)}`);
    } else if (snapshot.rubric.gradedPoints.length) {
      push(`Graded on: ${clip(snapshot.rubric.gradedPoints.join("; "), 140)}`);
    }
    if (snapshot.directions.decision) push(`Student direction: ${clip(snapshot.directions.decision, 140)}`);
    if (snapshot.directions.leader) push(`Chosen example: ${clip(snapshot.directions.leader, 140)}`);
    if (snapshot.directions.storyAngle) push(`Personal angle: ${clip(snapshot.directions.storyAngle, 120)}`);
    if (snapshot.directions.earlyTake) push(`Early stance: ${clip(snapshot.directions.earlyTake, 120)}`);
    pushSourcesAndCitations(180, 200);
    if (!lines.length && !recentLines.length) return "";
    const prefixParts = recentLines.length ? [MEMORY_HEADER, RECENT_CONVO_HEADER, ...recentLines] : [MEMORY_HEADER];
    return joinMemoryPrefixAndBody(prefixParts.join("\n"), lines.join("\n"), maxChars);
  }

  if (snapshot.assignment.title) push(`Paper title: ${clip(snapshot.assignment.title, 120)}`);
  if (snapshot.assignment.ask) push(`Assignment ask: ${clip(snapshot.assignment.ask, 260)}`);
  else if (snapshot.assignment.prompt) push(`Assignment prompt: ${clip(snapshot.assignment.prompt, 260)}`);
  if (snapshot.assignment.rawExcerpt && !snapshot.assignment.ask) push(`Assignment excerpt: ${clip(snapshot.assignment.rawExcerpt, 280)}`);
  if (snapshot.assignment.files.length) push(`Assignment files: ${snapshot.assignment.files.map((f) => f.name).join(", ")}`);
  if (snapshot.assignment.mustInclude.length) push(`Must include: ${clip(snapshot.assignment.mustInclude.join("; "), 220)}`);
  if (snapshot.rubric.requiredLength) push(`Length target: ${snapshot.rubric.requiredLength}`);
  if (snapshot.rubric.formattingRules) push(`Format rules: ${clip(snapshot.rubric.formattingRules, 140)}`);
  if (snapshot.rubric.criteria.length) {
    push(`Rubric criteria: ${clip(snapshot.rubric.criteria.map((c) => `${c.name}${c.weight ? ` (${c.weight})` : ""}${c.detail ? `: ${c.detail}` : ""}`).join(" | "), 280)}`);
  } else if (snapshot.rubric.gradedPoints.length) {
    push(`Graded on: ${clip(snapshot.rubric.gradedPoints.join("; "), 180)}`);
  }

  if (snapshot.directions.decision) push(`Student direction: ${clip(snapshot.directions.decision, 200)}`);
  if (snapshot.directions.leader) push(`Chosen example: ${clip(snapshot.directions.leader, 200)}`);
  if (snapshot.directions.storyAngle) push(`Personal angle: ${clip(snapshot.directions.storyAngle, 160)}`);
  if (snapshot.directions.earlyTake) push(`Early stance: ${clip(snapshot.directions.earlyTake, 160)}`);
  if (snapshot.directions.revisionShifts.length) push(`Recent changes: ${clip(snapshot.directions.revisionShifts.slice(-3).join("; "), 180)}`);

  if (snapshot.progressBySection.length) {
    push(`Section progress: ${snapshot.progressBySection.map((s) => `${s.title} [${s.state}, ${s.sentenceCount}s, ${s.activeIdeaCount} active/${s.retiredIdeaCount} retired notes]`).join("; ")}`);
  }
  for (const sec of snapshot.document.sections) {
    if (sec.prose) push(`Draft (${sec.title}, student text): ${sec.prose.trim()}`);
    if (sec.activeNotes.length) push(`Notes (${sec.title}): ${sec.activeNotes.slice(-4).join(" | ")}`);
  }

  pushRetrieved(4, 200);
  pushSourcesAndCitations(260, 360);
  if (snapshot.flowCheck.openCount || snapshot.flowCheck.fixedCount || snapshot.flowCheck.skippedCount) {
    const fc = [`${snapshot.flowCheck.openCount} open`, `${snapshot.flowCheck.fixedCount} fixed`, `${snapshot.flowCheck.skippedCount} skipped`, snapshot.flowCheck.openSummaries.length ? `open items: ${clip(snapshot.flowCheck.openSummaries.slice(0, 2).join(" | "), 180)}` : ""].filter(Boolean);
    push(`Proofing status: ${fc.join("; ")}`);
  }
  if (snapshot.grade.latestPercent !== null) {
    push(`Latest evaluation: ${snapshot.grade.latestPercent}%${snapshot.grade.stale ? " (paper edited since)" : ""}${snapshot.grade.topNotes[0] ? ` — ${clip(snapshot.grade.topNotes[0], 160)}` : ""}`);
  }
  if (snapshot.remainingRequirements.length) push(`Remaining work: ${clip(snapshot.remainingRequirements.join("; "), 220)}`);
  if (snapshot.coachingObjectives.length) push(`Coaching focus: ${clip(snapshot.coachingObjectives.join(" "), 220)}`);

  if (!lines.length && !recentLines.length) return "";
  const prefixParts = recentLines.length ? [MEMORY_HEADER, RECENT_CONVO_HEADER, ...recentLines] : [MEMORY_HEADER];
  return joinMemoryPrefixAndBody(prefixParts.join("\n"), lines.join("\n"), maxChars);
}

const cleanRecapPart = (text: string, max: number) =>
  clip(text, max)
    .replace(/\?/g, "")
    .replace(/\b(Stage\s*\d+|Research|Drafting|Flow checks|Formatting|Pau's grade)\b/gi, "")
    .replace(/\s+/g, " ")
    .replace(/[.!?\s]+$/, "")
    .trim();

export function buildMemoryWelcomeRecap(snapshot: PaperMemorySnapshot): string | null {
  const hasMeaningful =
    Boolean(snapshot.assignment.title || snapshot.assignment.ask || snapshot.assignment.prompt) &&
    (Boolean(snapshot.directions.decision || snapshot.directions.leader || snapshot.directions.storyAngle) ||
      snapshot.document.sections.some((s) => s.prose.length > 0 || s.activeNotes.length > 0) ||
      snapshot.allTurns.length > 0 ||
      snapshot.flowCheck.fixedCount > 0 ||
      snapshot.grade.latestPercent !== null);
  if (!hasMeaningful) return null;

  const topic = cleanRecapPart(snapshot.assignment.title || snapshot.assignment.ask || snapshot.assignment.prompt || "your topic", 90) || "your topic";
  const direction = snapshot.directions.decision || snapshot.directions.leader || snapshot.directions.storyAngle || snapshot.directions.earlyTake;
  const parts = [
    direction
      ? `Welcome back. Your paper on ${topic} is headed toward ${cleanRecapPart(direction, 110)}.`
      : `Welcome back. Your paper on ${topic} is saved right where you left it.`,
  ];

  const written = snapshot.progressBySection.filter((s) => s.state === "drafted" || s.state === "partial");
  if (written.length) {
    parts.push(`So far you have written ${written.slice(0, 3).map((s) => `${cleanRecapPart(s.title, 40)} (${s.sentenceCount} ${s.sentenceCount === 1 ? "sentence" : "sentences"})`).join(", ")}.`);
  } else {
    const withIdeas = snapshot.progressBySection.filter((s) => s.state === "ideas_only");
    if (withIdeas.length) parts.push(`You already have ideas saved for ${withIdeas.slice(0, 3).map((s) => cleanRecapPart(s.title, 40)).join(", ")}.`);
  }

  const nextOpen = snapshot.progressBySection.filter((s) => s.state === "empty" || s.state === "ideas_only");
  const remaining = [
    nextOpen.length ? `writing ${nextOpen.slice(0, 2).map((s) => cleanRecapPart(s.title, 40)).join(" and ")}` : "",
    snapshot.flowCheck.openCount > 0 ? `checking ${snapshot.flowCheck.openCount} open ${snapshot.flowCheck.openCount === 1 ? "flag" : "flags"}` : "",
  ].filter(Boolean);
  parts.push(remaining.length ? `What remains is ${remaining.join(" and ")}.` : "What remains is a final read-through and finishing touches.");
  return parts.join(" ").replace(/\?/g, "");
}
