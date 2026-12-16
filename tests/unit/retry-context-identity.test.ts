import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INTAKE_PAST_KEY } from "@/lib/chat/past-chat";
import { CHAT_LOG_KEY } from "@/lib/coaching/chat-log";
import {
  buildPaperMemorySnapshot,
  CONVERSATION_MEMORY_KEY,
  formatPaperMemoryBlock,
  MAX_CONVERSATION_TURNS,
  mergeConversationTurns,
  parseConversationMemory,
  retrieveRelevantMemory,
  type ConversationTurn,
} from "@/lib/memory/paper-memory";
import { replyInputFor } from "@/lib/coach/continuous-input";

const PAPER_ID = "22222222-3333-4444-8555-666666666666";
const OWNER_ID = "user-retry-owner-synthetic";

type FakeRow = Record<string, unknown>;

type CapturedModelCall = {
  fn: "grokChatTextStream" | "grokChatText" | "grokChatJson";
  system: string;
  user: string;
  schemaName?: string;
};

type FakeDbState = {
  papers: FakeRow[];
  assignments: FakeRow[];
  assignment_files: FakeRow[];
  intake_answers: FakeRow[];
  paper_autosaves: FakeRow[];
};

let dbState: FakeDbState;
let capturedCalls: CapturedModelCall[] = [];
let streamFail = false;
let textFail = false;
let jsonFail = false;
let streamReplyText = "Synthetic continuous reply. Which example fits your claim best?";
let textReplyText = "Synthetic non-stream continuous reply. What should come next?";
let structuredExplainText = "Synthetic structured reply for non-continuous mode.";
let structuredQuestionText = "Which detail supports that claim?";
let flagReplyText = "That transition jumps sharply between ideas. How do those two points connect?";

function resetState(seedTurns: ConversationTurn[] = []) {
  capturedCalls = [];
  streamFail = false;
  textFail = false;
  jsonFail = false;
  streamReplyText = "Synthetic continuous reply. Which example fits your claim best?";
  textReplyText = "Synthetic non-stream continuous reply. What should come next?";
  structuredExplainText = "Synthetic structured reply for non-continuous mode.";
  structuredQuestionText = "Which detail supports that claim?";
  flagReplyText = "That transition jumps sharply between ideas. How do those two points connect?";
  const updatedAt = "2026-12-16T08:00:00.000Z";
  dbState = {
    papers: [
      {
        id: PAPER_ID,
        user_id: OWNER_ID,
        title: "Synthetic Commuter Paper",
        assignment_prompt: "Analyze how transit schedules shape daily study habits.",
        required_length: "1,200 words",
        citation_style: "APA 7",
        current_stage: 2,
      },
    ],
    assignments: [
      {
        paper_id: PAPER_ID,
        user_id: OWNER_ID,
        raw_text: "Synthetic assignment prompt text.",
        requirements: null,
        story_angle: null,
      },
    ],
    assignment_files: [],
    intake_answers: [],
    paper_autosaves: seedTurns.length
      ? [
          {
            paper_id: PAPER_ID,
            user_id: OWNER_ID,
            field_key: CONVERSATION_MEMORY_KEY,
            draft_text: JSON.stringify({ v: 1, turns: seedTurns, updatedAt }),
            submitted: true,
            updated_at: updatedAt,
          },
        ]
      : [],
  };
}

function createFakeSupabase() {
  const tableRows = (table: string): FakeRow[] => {
    if (table === "papers") return dbState.papers;
    if (table === "assignments") return dbState.assignments;
    if (table === "assignment_files") return dbState.assignment_files;
    if (table === "intake_answers") return dbState.intake_answers;
    if (table === "paper_autosaves") return dbState.paper_autosaves;
    return [];
  };

  return {
    auth: {
      getClaims: async () => ({ data: { claims: { sub: OWNER_ID } }, error: null }),
      getUser: async () => ({ data: { user: { id: OWNER_ID } }, error: null }),
    },
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const inFilters: Record<string, unknown[]> = {};
      let pendingUpdate: Record<string, unknown> | null = null;
      let isSelect = false;

      const matches = (rows: FakeRow[]) =>
        rows.filter(
          (row) =>
            Object.entries(filters).every(([k, v]) => row[k] === v) &&
            Object.entries(inFilters).every(([k, vals]) => vals.includes(row[k])),
        );

      const execSelect = () => ({ data: matches(tableRows(table)), error: null });

      const execUpdate = () => {
        const matched = matches(tableRows(table));
        if (!matched.length) return { data: [], error: null };
        for (const row of matched) Object.assign(row, pendingUpdate);
        return { data: matched.map((r) => ({ paper_id: r.paper_id })), error: null };
      };

      const query: Record<string, unknown> = {
        select: () => {
          isSelect = true;
          return query;
        },
        eq: (k: string, v: unknown) => {
          filters[k] = v;
          return query;
        },
        in: (k: string, vals: unknown[]) => {
          inFilters[k] = vals;
          return query;
        },
        or: () => query,
        order: () => query,
        limit: () => query,
        maybeSingle: async () => {
          const res = execSelect();
          return { data: Array.isArray(res.data) ? (res.data[0] ?? null) : null, error: null };
        },
        insert: async (row: FakeRow) => {
          if (table === "paper_autosaves") {
            const dup = dbState.paper_autosaves.some(
              (r) => r.paper_id === row.paper_id && r.field_key === row.field_key,
            );
            if (dup) return { error: { code: "23505", message: "duplicate key" } };
            dbState.paper_autosaves.push({ ...row });
          }
          return { error: null };
        },
        update: (vals: Record<string, unknown>) => {
          pendingUpdate = vals;
          return query;
        },
        upsert: async (row: FakeRow) => {
          if (table === "paper_autosaves") {
            dbState.paper_autosaves = [
              ...dbState.paper_autosaves.filter(
                (r) => !(r.paper_id === row.paper_id && r.field_key === row.field_key),
              ),
              { ...row },
            ];
          }
          return { error: null };
        },
        then: (resolve: (val: unknown) => unknown) => {
          if (pendingUpdate) return Promise.resolve(execUpdate()).then(resolve);
          if (isSelect) return Promise.resolve(execSelect()).then(resolve);
          return Promise.resolve({ data: [], error: null }).then(resolve);
        },
      };
      return query;
    },
  };
}

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: () => undefined,
}));
vi.mock("@/lib/env", async (orig) => ({
  ...(await orig<typeof import("@/lib/env")>()),
  hasSupabaseConfig: () => true,
}));
vi.mock("@/lib/demo/session-server", () => ({
  getDemoSession: async () => null,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createFakeSupabase(),
}));
vi.mock("@/lib/server/ghost/store", () => ({
  readGhost: async () => null,
  backfillGhost: async () => undefined,
}));
vi.mock("@/lib/server/skeleton/ghost", () => ({
  readGhost: async () => null,
  shapeDecisionsBlock: () => "",
}));
vi.mock("@/lib/server/papers/draft-sentences-store", () => ({
  loadPaperDraftSentences: async () => ({}),
  mergeAutosaveSentenceRecords: () => ({}),
}));
vi.mock("@/lib/server/papers/shared-document-store", () => ({
  loadSharedDocument: async () => ({ document: null }),
  patchSharedDocument: async () => ({ ok: true, document: null }),
}));
vi.mock("@/lib/server/coach/chat-assignment", () => ({
  captureAssignmentFromChat: async () => null,
}));
vi.mock("@/lib/server/coach/continuous-apply", () => ({
  applyContinuousTurnSideEffects: async () => ({
    docUpdated: false,
    document: null,
    updatedTitle: null,
    correctedFields: [],
  }),
}));
vi.mock("@/lib/ai/grok", () => ({
  MODEL_FAST: "grok-test-fast",
  grokChatTextStream: async (opts: { system: string; user: string; onDelta?: (piece: string) => void }) => {
    capturedCalls.push({ fn: "grokChatTextStream", system: opts.system, user: opts.user });
    if (streamFail) throw new Error("synthetic stream failure");
    opts.onDelta?.(streamReplyText);
    return { ok: true as const, text: streamReplyText };
  },
  grokChatText: async (opts: { system: string; user: string }) => {
    capturedCalls.push({ fn: "grokChatText", system: opts.system, user: opts.user });
    if (textFail) throw new Error("synthetic text failure");
    return { ok: true as const, text: textReplyText };
  },
  grokChatJson: async (opts: { system: string; user: string; jsonSchema?: { name?: string } }) => {
    capturedCalls.push({
      fn: "grokChatJson",
      system: opts.system,
      user: opts.user,
      schemaName: opts.jsonSchema?.name,
    });
    if (jsonFail) throw new Error("synthetic json failure");
    if (opts.jsonSchema?.name === "continuous_capture") {
      return { ok: true as const, text: JSON.stringify({ paragraphIntent: "none" }) };
    }
    if (opts.jsonSchema?.name === "coach_flag_ask") {
      return { ok: true as const, text: JSON.stringify({ paras: [flagReplyText] }) };
    }
    return {
      ok: true as const,
      text: JSON.stringify({
        explain: structuredExplainText,
        readingPoints: [],
        leaderFacts: [],
        question: structuredQuestionText,
      }),
    };
  },
}));

function readStoredTurns(): ConversationTurn[] {
  const row = dbState.paper_autosaves.filter((r) => r.field_key === CONVERSATION_MEMORY_KEY)[0];
  return parseConversationMemory(row ? String(row.draft_text) : "").turns;
}

async function postAnswer(body: Record<string, unknown>) {
  const { POST } = await import("@/app/api/papers/[paperId]/coach/answer/route");
  const res = await POST(
    new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ paperId: PAPER_ID }) },
  );
  if (body.stream === true) {
    const events = (await res.text())
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    const done = events.filter((e) => e.type === "done")[0] ?? {};
    return { status: res.status, done, events };
  }
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, done: json, events: [] };
}

const FLAG_CONTEXT = {
  id: "flag-transition-1",
  type: "transition",
  reason: "Clarify how this sentence links to the previous claim.",
  sectionKey: "body1",
  sectionTitle: "Body 1",
  prev: "Bus delays cut into evening study blocks.",
  current: "Students often shift reading to weekends.",
  next: "Campus libraries stay busy on Sunday afternoons.",
};

describe("Retry context de-duplication by turn id", () => {
  beforeEach(() => {
    resetState();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("continuous chat retry after failed streamed reply sends current message once and saves one exchange", async () => {
    resetState([
      {
        id: "prior-s-1",
        who: "student",
        text: "Earlier opener about transit delays.",
        channel: "typed",
        sectionKey: null,
        at: "2026-12-16T07:50:00.000Z",
      },
      {
        id: "pau_prior-s-1",
        who: "pau",
        text: "Good opener. What specific habit changed?",
        channel: "typed",
        sectionKey: null,
        at: "2026-12-16T07:51:00.000Z",
      },
    ]);

    const turnId = "cont-retry-after-fail";
    const msg = "Late evening buses force students to rewrite study blocks.";

    streamFail = true;
    const first = await postAnswer({
      mode: "answer",
      stage: 2,
      message: msg,
      clientTurnId: turnId,
      continuous: true,
      stream: true,
    });
    expect(first.status).toBe(200);
    expect(first.done.generationFailed).toBe(true);
    expect(first.done.studentSaved).toBe(true);
    expect(readStoredTurns().filter((t) => t.id === turnId)).toHaveLength(1);

    capturedCalls = [];
    streamFail = false;
    const retry = await postAnswer({
      mode: "answer",
      stage: 2,
      message: msg,
      clientTurnId: turnId,
      continuous: true,
      stream: true,
    });
    expect(retry.status).toBe(200);
    expect(retry.done.conversationSaved).toBe(true);

    const streamCall = capturedCalls.filter((c) => c.fn === "grokChatTextStream")[0]!;
    const captureCall = capturedCalls.filter((c) => c.fn === "grokChatJson" && c.schemaName === "continuous_capture")[0]!;
    const replyPayload = JSON.parse(streamCall.user) as {
      conversation: { who: string; text: string }[];
      student_message: string;
      paper_context: string;
    };
    const capturePayload = JSON.parse(captureCall.user) as {
      conversation: { who: string; text: string }[];
      student_message: string;
    };

    expect(replyPayload.student_message).toBe(msg);
    expect(replyPayload.conversation).toEqual([
      { who: "student", text: "Earlier opener about transit delays." },
      { who: "pau", text: "Good opener. What specific habit changed?" },
      { who: "student", text: msg },
    ]);
    expect(replyPayload.conversation.filter((t) => t.text === msg)).toHaveLength(1);
    expect(replyPayload.paper_context).not.toContain(msg);
    expect(capturePayload.conversation).toEqual(replyPayload.conversation);
    expect(capturePayload.student_message).toBe(msg);

    const stored = readStoredTurns();
    expect(stored.filter((t) => t.id === turnId)).toHaveLength(1);
    expect(stored.filter((t) => t.id === `pau_${turnId}`)).toHaveLength(1);
  });

  it("continuous chat resend with same id after saved exchange omits both saved turns from history and keeps storage unchanged", async () => {
    const turnId = "cont-resend-saved";
    const msg = "Express routes leave fewer gaps between classes.";
    textReplyText = "Original saved reply for express routes. Why does that schedule help?";

    const first = await postAnswer({
      mode: "answer",
      stage: 2,
      message: msg,
      clientTurnId: turnId,
      continuous: true,
      stream: false,
    });
    expect(first.status).toBe(200);
    expect(readStoredTurns().map((t) => t.id)).toEqual([turnId, `pau_${turnId}`]);

    capturedCalls = [];
    textReplyText = "Regenerated reply text that must not duplicate storage.";
    const resend = await postAnswer({
      mode: "answer",
      stage: 2,
      message: msg,
      clientTurnId: turnId,
      continuous: true,
      stream: false,
    });
    expect(resend.status).toBe(200);
    expect(resend.done.conversationSaved).toBe(true);

    const textCall = capturedCalls.filter((c) => c.fn === "grokChatText")[0]!;
    const captureCall = capturedCalls.filter((c) => c.fn === "grokChatJson" && c.schemaName === "continuous_capture")[0]!;
    const replyPayload = JSON.parse(textCall.user) as {
      conversation: { who: string; text: string }[];
      student_message: string;
      paper_context: string;
      progress: { lastQuestionPauAsked: string | null } | null;
    };
    const capturePayload = JSON.parse(captureCall.user) as {
      conversation: { who: string; text: string }[];
      student_message: string;
    };

    expect(replyPayload.student_message).toBe(msg);
    expect(replyPayload.conversation).toEqual([{ who: "student", text: msg }]);
    expect(replyPayload.paper_context).not.toContain(msg);
    expect(replyPayload.paper_context).not.toContain("Original saved reply for express routes.");
    expect(replyPayload.progress?.lastQuestionPauAsked ?? null).toBeNull();
    expect(capturePayload.conversation).toEqual([{ who: "student", text: msg }]);

    const stored = readStoredTurns();
    expect(stored).toHaveLength(2);
    expect(stored.filter((t) => t.id === turnId)).toHaveLength(1);
    expect(stored.filter((t) => t.id === `pau_${turnId}`)).toHaveLength(1);
    expect(stored[1]?.text).toBe("Original saved reply for express routes. Why does that schedule help?");
  });

  it("continuous chat retry when other turns were saved after the failed turn avoids duplicates in conversation and retrieved memory", async () => {
    const failedId = "cont-early-failed";
    const msg = "Commuter rail punctuality shapes evening library attendance.";
    const seedTurns: ConversationTurn[] = [
      {
        id: failedId,
        who: "student",
        text: msg,
        channel: "typed",
        sectionKey: "body1",
        at: "2026-12-16T07:00:00.000Z",
      },
      {
        id: "tab-s-1",
        who: "student",
        text: "Another tab turn about cafe noise levels.",
        channel: "typed",
        sectionKey: "body2",
        at: "2026-12-16T07:05:00.000Z",
      },
      {
        id: "pau_tab-s-1",
        who: "pau",
        text: "How do cafe noise levels compare to dorms?",
        channel: "typed",
        sectionKey: "body2",
        at: "2026-12-16T07:06:00.000Z",
      },
      {
        id: "tab-s-2",
        who: "student",
        text: "Dorms stay louder past ten at night.",
        channel: "typed",
        sectionKey: "body2",
        at: "2026-12-16T07:07:00.000Z",
      },
      {
        id: "pau_tab-s-2",
        who: "pau",
        text: "What detail shows that contrast clearly?",
        channel: "typed",
        sectionKey: "body2",
        at: "2026-12-16T07:08:00.000Z",
      },
      {
        id: "tab-s-3",
        who: "student",
        text: "Quiet study rooms fill up before finals.",
        channel: "typed",
        sectionKey: "body2",
        at: "2026-12-16T07:09:00.000Z",
      },
      {
        id: "pau_tab-s-3",
        who: "pau",
        text: "Keep that observation for your second body paragraph.",
        channel: "typed",
        sectionKey: "body2",
        at: "2026-12-16T07:10:00.000Z",
      },
      {
        id: "tab-s-4",
        who: "student",
        text: "Group tables stay booked all afternoon.",
        channel: "typed",
        sectionKey: "body2",
        at: "2026-12-16T07:11:00.000Z",
      },
    ];
    resetState(seedTurns);

    const retry = await postAnswer({
      mode: "answer",
      stage: 2,
      section: "body1",
      message: msg,
      clientTurnId: failedId,
      continuous: true,
      stream: true,
    });
    expect(retry.status).toBe(200);

    const streamCall = capturedCalls.filter((c) => c.fn === "grokChatTextStream")[0]!;
    const replyPayload = JSON.parse(streamCall.user) as {
      conversation: { who: string; text: string }[];
      student_message: string;
      paper_context: string;
    };

    expect(replyPayload.conversation.filter((t) => t.text === msg)).toHaveLength(1);
    expect(replyPayload.conversation.at(-1)).toEqual({ who: "student", text: msg });
    expect(replyPayload.conversation.some((t) => t.text === "Another tab turn about cafe noise levels.")).toBe(true);
    expect(replyPayload.paper_context).not.toContain(msg);

    const stored = readStoredTurns();
    expect(stored.filter((t) => t.id === failedId)).toHaveLength(1);
    expect(stored.filter((t) => t.id === `pau_${failedId}`)).toHaveLength(1);

    // Resending the same older id after pau_<id> was saved must also exclude pau_<id> from retrieved/recent memory.
    capturedCalls = [];
    const savedReplyText = stored.filter((t) => t.id === `pau_${failedId}`)[0]!.text;
    const resendOlder = await postAnswer({
      mode: "answer",
      stage: 2,
      section: "body1",
      message: msg,
      clientTurnId: failedId,
      stream: false,
    });
    expect(resendOlder.status).toBe(200);
    const resendOlderUser = JSON.parse(capturedCalls[0]!.user) as { student_message: string; paper_context: string };
    expect(resendOlderUser.student_message).toBe(msg);
    expect(resendOlderUser.paper_context).not.toContain(msg);
    expect(resendOlderUser.paper_context).not.toContain(savedReplyText);
    const storedAfterResend = readStoredTurns();
    expect(storedAfterResend.filter((t) => t.id === failedId)).toHaveLength(1);
    expect(storedAfterResend.filter((t) => t.id === `pau_${failedId}`)).toHaveLength(1);
  });

  it("continuous chat preserves intentional repeats with fresh turn ids in model context and storage", async () => {
    const repeatedMsg = "Yes, focus on morning bus reliability.";

    // Turn 1 fails so the last saved turn in history is this exact student text with id rep-1.
    streamFail = true;
    await postAnswer({
      mode: "answer",
      stage: 2,
      message: repeatedMsg,
      clientTurnId: "rep-1",
      continuous: true,
      stream: true,
    });
    expect(readStoredTurns().map((t) => t.id)).toEqual(["rep-1"]);

    // Turn 2 intentionally repeats the exact text with a fresh id rep-2.
    capturedCalls = [];
    streamFail = false;
    streamReplyText = "First reply to your morning bus point.";
    await postAnswer({
      mode: "answer",
      stage: 2,
      message: repeatedMsg,
      clientTurnId: "rep-2",
      continuous: true,
      stream: true,
    });

    const call2 = capturedCalls.filter((c) => c.fn === "grokChatTextStream")[0]!;
    const payload2 = JSON.parse(call2.user) as {
      conversation: { who: string; text: string }[];
      student_message: string;
    };
    expect(payload2.conversation).toEqual([
      { who: "student", text: repeatedMsg },
      { who: "student", text: repeatedMsg },
    ]);
    expect(readStoredTurns().map((t) => t.id)).toEqual(["rep-1", "rep-2", "pau_rep-2"]);

    // Turn 3 repeats the exact text again with fresh id rep-3 after rep-2 succeeded.
    capturedCalls = [];
    streamReplyText = "Second reply to your morning bus point.";
    await postAnswer({
      mode: "answer",
      stage: 2,
      message: repeatedMsg,
      clientTurnId: "rep-3",
      continuous: true,
      stream: true,
    });

    const call3 = capturedCalls.filter((c) => c.fn === "grokChatTextStream")[0]!;
    const payload3 = JSON.parse(call3.user) as {
      conversation: { who: string; text: string }[];
    };
    expect(payload3.conversation).toEqual([
      { who: "student", text: repeatedMsg },
      { who: "student", text: repeatedMsg },
      { who: "pau", text: "First reply to your morning bus point." },
      { who: "student", text: repeatedMsg },
    ]);
    expect(readStoredTurns().map((t) => t.id)).toEqual(["rep-1", "rep-2", "pau_rep-2", "rep-3", "pau_rep-3"]);
  });

  it("non-continuous coach/answer deduplicates retries by id, omits saved reply on resend, and keeps intentional repeats", async () => {
    const turnId = "nc-turn-1";
    const msg = "How do shuttle intervals affect commuter study stamina?";

    // 1. Failure saves student turn only.
    jsonFail = true;
    const failed = await postAnswer({
      mode: "answer",
      stage: 1,
      message: msg,
      clientTurnId: turnId,
      stream: false,
    });
    expect(failed.status).toBe(500);
    expect(readStoredTurns().map((t) => t.id)).toEqual([turnId]);

    // 2. Retry with same id: paper_context must omit the saved student turn.
    capturedCalls = [];
    jsonFail = false;
    structuredExplainText = "Original non-continuous explanation about shuttle intervals.";
    const retry = await postAnswer({
      mode: "answer",
      stage: 1,
      message: msg,
      clientTurnId: turnId,
      stream: false,
    });
    expect(retry.status).toBe(200);
    const retryUser = JSON.parse(capturedCalls[0]!.user) as { student_message: string; paper_context: string };
    expect(retryUser.student_message).toBe(msg);
    expect(retryUser.paper_context).not.toContain(msg);
    expect(readStoredTurns().map((t) => t.id)).toEqual([turnId, `pau_${turnId}`]);

    // 3. Resend same id after exchange saved: paper_context omits both student turn and pau_<id>; storage unchanged.
    capturedCalls = [];
    structuredExplainText = "Alternate explanation that must not create a second reply.";
    const resend = await postAnswer({
      mode: "answer",
      stage: 1,
      message: msg,
      clientTurnId: turnId,
      stream: false,
    });
    expect(resend.status).toBe(200);
    const resendUser = JSON.parse(capturedCalls[0]!.user) as { student_message: string; paper_context: string };
    expect(resendUser.student_message).toBe(msg);
    expect(resendUser.paper_context).not.toContain(msg);
    expect(resendUser.paper_context).not.toContain("Original non-continuous explanation about shuttle intervals.");
    const afterResend = readStoredTurns();
    expect(afterResend).toHaveLength(2);
    expect(afterResend[1]?.text).toContain("Original non-continuous explanation about shuttle intervals.");

    // 4. Intentional repeat with a fresh id: paper_context keeps the earlier turn and reply, and storage saves both.
    capturedCalls = [];
    structuredExplainText = "Fresh reply for intentional non-continuous repeat.";
    const repeat = await postAnswer({
      mode: "answer",
      stage: 1,
      message: msg,
      clientTurnId: "nc-turn-2",
      stream: false,
    });
    expect(repeat.status).toBe(200);
    const repeatUser = JSON.parse(capturedCalls[0]!.user) as { student_message: string; paper_context: string };
    expect(repeatUser.student_message).toBe(msg);
    expect(repeatUser.paper_context).toContain(msg);
    expect(repeatUser.paper_context).toContain("Original non-continuous explanation about shuttle intervals.");
    expect(readStoredTurns().map((t) => t.id)).toEqual([turnId, `pau_${turnId}`, "nc-turn-2", "pau_nc-turn-2"]);
  });

  it("non-continuous retry with intervening turns excludes the retried turn from both recent and retrieved memory", async () => {
    const failedId = "nc-early-failed";
    const msg = "Night shuttle frequency alters weekend textbook review.";
    resetState([
      {
        id: failedId,
        who: "student",
        text: msg,
        channel: "typed",
        sectionKey: "body1",
        at: "2026-12-16T07:00:00.000Z",
      },
      { id: "nc-other-1", who: "student", text: "Other note one.", channel: "typed", sectionKey: "body2", at: "2026-12-16T07:01:00.000Z" },
      { id: "pau_nc-other-1", who: "pau", text: "Reply one.", channel: "typed", sectionKey: "body2", at: "2026-12-16T07:02:00.000Z" },
      { id: "nc-other-2", who: "student", text: "Other note two.", channel: "typed", sectionKey: "body2", at: "2026-12-16T07:03:00.000Z" },
      { id: "pau_nc-other-2", who: "pau", text: "Reply two.", channel: "typed", sectionKey: "body2", at: "2026-12-16T07:04:00.000Z" },
      { id: "nc-other-3", who: "student", text: "Other note three.", channel: "typed", sectionKey: "body2", at: "2026-12-16T07:05:00.000Z" },
      { id: "pau_nc-other-3", who: "pau", text: "Reply three.", channel: "typed", sectionKey: "body2", at: "2026-12-16T07:06:00.000Z" },
      { id: "nc-other-4", who: "student", text: "Other note four.", channel: "typed", sectionKey: "body2", at: "2026-12-16T07:07:00.000Z" },
    ]);

    const res = await postAnswer({
      mode: "answer",
      stage: 2,
      section: "body1",
      message: msg,
      clientTurnId: failedId,
      stream: false,
    });
    expect(res.status).toBe(200);
    const userPayload = JSON.parse(capturedCalls[0]!.user) as { student_message: string; paper_context: string };
    expect(userPayload.student_message).toBe(msg);
    expect(userPayload.paper_context).not.toContain(msg);
    expect(userPayload.paper_context).toContain("Other note four.");

    const stored = readStoredTurns();
    expect(stored.filter((t) => t.id === failedId)).toHaveLength(1);
    expect(stored.filter((t) => t.id === `pau_${failedId}`)).toHaveLength(1);

    // Resending the same older id after pau_<id> was saved must also exclude pau_<id> from retrieved/recent memory.
    capturedCalls = [];
    const savedReplyText = stored.filter((t) => t.id === `pau_${failedId}`)[0]!.text;
    const resendOlder = await postAnswer({
      mode: "answer",
      stage: 2,
      section: "body1",
      message: msg,
      clientTurnId: failedId,
      stream: false,
    });
    expect(resendOlder.status).toBe(200);
    const resendOlderUser = JSON.parse(capturedCalls[0]!.user) as { student_message: string; paper_context: string };
    expect(resendOlderUser.student_message).toBe(msg);
    expect(resendOlderUser.paper_context).not.toContain(msg);
    expect(resendOlderUser.paper_context).not.toContain(savedReplyText);
    const storedAfterResend = readStoredTurns();
    expect(storedAfterResend.filter((t) => t.id === failedId)).toHaveLength(1);
    expect(storedAfterResend.filter((t) => t.id === `pau_${failedId}`)).toHaveLength(1);
  });

  it("flag Ask deduplicates retries by id, omits saved reply on resend, handles intervening turns, and keeps intentional repeats", async () => {
    const turnId = "flag-turn-1";
    const msg = "How can I bridge bus delays into weekend study shifts?";

    // 1. Failure saves student turn only.
    jsonFail = true;
    const failed = await postAnswer({
      mode: "answer",
      stage: 3,
      section: "body1",
      message: msg,
      clientTurnId: turnId,
      flagContext: FLAG_CONTEXT,
    });
    expect(failed.status).toBe(500);
    expect(readStoredTurns().map((t) => t.id)).toEqual([turnId]);

    // 2. Retry with same id: paper_context and same_flag_last_student_turn exclude flag-turn-1.
    capturedCalls = [];
    jsonFail = false;
    flagReplyText = "Original saved flag coaching reply. Which shift fits best?";
    const retry = await postAnswer({
      mode: "answer",
      stage: 3,
      section: "body1",
      message: msg,
      clientTurnId: turnId,
      flagContext: FLAG_CONTEXT,
    });
    expect(retry.status).toBe(200);
    const retryUser = JSON.parse(capturedCalls[0]!.user) as {
      student_question: string;
      paper_context: string;
      same_flag_last_student_turn?: string;
    };
    expect(retryUser.student_question).toBe(msg);
    expect(retryUser.paper_context).not.toContain(msg);
    expect(retryUser.same_flag_last_student_turn).toBeUndefined();
    expect(readStoredTurns().map((t) => t.id)).toEqual([turnId, `pau_${turnId}`]);

    // 3. Resend same id after exchange saved: omits both saved turn and pau_<id>, keeps storage unchanged.
    capturedCalls = [];
    flagReplyText = "Different flag reply that must not create a duplicate.";
    const resend = await postAnswer({
      mode: "answer",
      stage: 3,
      section: "body1",
      message: msg,
      clientTurnId: turnId,
      flagContext: FLAG_CONTEXT,
    });
    expect(resend.status).toBe(200);
    const resendUser = JSON.parse(capturedCalls[0]!.user) as {
      student_question: string;
      paper_context: string;
      same_flag_last_student_turn?: string;
    };
    expect(resendUser.student_question).toBe(msg);
    expect(resendUser.paper_context).not.toContain(msg);
    expect(resendUser.paper_context).not.toContain("Original saved flag coaching reply.");
    expect(resendUser.same_flag_last_student_turn).toBeUndefined();
    const afterResend = readStoredTurns();
    expect(afterResend).toHaveLength(2);
    expect(afterResend[1]?.text).toBe("Original saved flag coaching reply. Which shift fits best?");

    // 4. Intentional repeat with a fresh id: earlier turn stays in paper_context and same_flag_last_student_turn.
    capturedCalls = [];
    flagReplyText = "Second coaching reply for intentional repeat. What relationship fits?";
    const repeat = await postAnswer({
      mode: "answer",
      stage: 3,
      section: "body1",
      message: msg,
      clientTurnId: "flag-turn-2",
      flagContext: FLAG_CONTEXT,
    });
    expect(repeat.status).toBe(200);
    const repeatUser = JSON.parse(capturedCalls[0]!.user) as {
      student_question: string;
      paper_context: string;
      same_flag_last_student_turn?: string;
    };
    expect(repeatUser.student_question).toBe(msg);
    expect(repeatUser.paper_context).toContain(msg);
    expect(repeatUser.paper_context).toContain("Original saved flag coaching reply.");
    expect(repeatUser.same_flag_last_student_turn).toBe(msg);
    expect(readStoredTurns().map((t) => t.id)).toEqual([turnId, `pau_${turnId}`, "flag-turn-2", "pau_flag-turn-2"]);

    // 5. Intervening turn after a failed flag turn: retry excludes failed turn and keeps intervening turn.
    const lateFailedId = "flag-late-failed";
    const lateMsg = "Does weekend reading need a contrast cue?";
    resetState([
      {
        id: lateFailedId,
        who: "student",
        text: lateMsg,
        channel: "typed",
        sectionKey: "body1",
        flagId: FLAG_CONTEXT.id,
        at: "2026-12-16T08:10:00.000Z",
      },
      {
        id: "flag-other-tab",
        who: "student",
        text: "Separate tab question about bus delays.",
        channel: "typed",
        sectionKey: "body1",
        flagId: FLAG_CONTEXT.id,
        at: "2026-12-16T08:11:00.000Z",
      },
      {
        id: "pau_flag-other-tab",
        who: "pau",
        text: "Focus on how delays trigger the shift. What links them?",
        channel: "typed",
        sectionKey: "body1",
        flagId: FLAG_CONTEXT.id,
        at: "2026-12-16T08:12:00.000Z",
      },
    ]);
    capturedCalls = [];
    const lateRetry = await postAnswer({
      mode: "answer",
      stage: 3,
      section: "body1",
      message: lateMsg,
      clientTurnId: lateFailedId,
      flagContext: FLAG_CONTEXT,
    });
    expect(lateRetry.status).toBe(200);
    const lateUser = JSON.parse(capturedCalls[0]!.user) as {
      student_question: string;
      paper_context: string;
      same_flag_last_student_turn?: string;
    };
    expect(lateUser.student_question).toBe(lateMsg);
    expect(lateUser.paper_context).not.toContain(lateMsg);
    expect(lateUser.paper_context).toContain("Separate tab question about bus delays.");
    expect(lateUser.same_flag_last_student_turn).toBe("Separate tab question about bus delays.");
    const lateStored = readStoredTurns();
    expect(lateStored.filter((t) => t.id === lateFailedId)).toHaveLength(1);
    expect(lateStored.filter((t) => t.id === `pau_${lateFailedId}`)).toHaveLength(1);
  });

  it("preserves legacy text-based behavior when clientTurnId is omitted", async () => {
    const msg = "What should my next paragraph cover?";
    const continuousInput = replyInputFor({
      section: "Body 1",
      ask: "",
      message: msg,
      block: "",
      skeleton: null,
      progress: null,
      turns: [{ who: "student", text: msg }],
    });
    expect((continuousInput.conversation as { who: string; text: string }[]).filter((t) => t.text === msg)).toHaveLength(1);

    resetState([
      {
        id: "legacy-flag-1",
        who: "student",
        text: msg,
        channel: "typed",
        sectionKey: "body1",
        flagId: FLAG_CONTEXT.id,
        at: "2026-12-16T08:00:00.000Z",
      },
    ]);
    const flagRes = await postAnswer({
      mode: "answer",
      stage: 3,
      section: "body1",
      message: msg,
      flagContext: FLAG_CONTEXT,
    });
    expect(flagRes.status).toBe(200);
    const flagUser = JSON.parse(capturedCalls[0]!.user) as {
      student_question: string;
      paper_context: string;
      same_flag_last_student_turn?: string;
    };
    expect(flagUser.student_question).toBe(msg);
    expect(flagUser.paper_context).not.toContain(msg);
    expect(flagUser.same_flag_last_student_turn).toBeUndefined();
  });

  it("deduplicates legacy chat_log and intake copies against conversation_memory while keeping repeats inside conversation_memory", () => {
    const studentLine = "Evening bus delays force students to shift reading to weekends.";
    const pauLine = "That is a sharp observation. Which evening route changed most?";
    const chatLogRows = [
      { id: "cl-1", who: "you", text: studentLine, sectionKey: "body1" },
      { id: "cl-2", who: "pau", text: pauLine, sectionKey: "body1" },
    ];
    const memoryCopies: ConversationTurn[] = [
      { id: "cm-1", who: "student", text: studentLine, channel: "typed", sectionKey: "body1", at: "2026-12-16T08:00:00.000Z" },
      { id: "pau_cm-1", who: "pau", text: pauLine, channel: "typed", sectionKey: "body1", at: "2026-12-16T08:00:05.000Z" },
    ];
    const legacyFromChatLog: ConversationTurn[] = [
      { id: "chatlog_cl-1", who: "student", text: studentLine, channel: "typed", sectionKey: "body1", at: "1970-01-01T00:02:00.000Z" },
      { id: "chatlog_cl-2", who: "pau", text: pauLine, channel: "typed", sectionKey: "body1", at: "1970-01-01T00:02:00.000Z" },
    ];
    // Baseline HEAD behavior: default mergeConversationTurns without keepRepeats.
    const headAllTurns = mergeConversationTurns(legacyFromChatLog, memoryCopies, MAX_CONVERSATION_TURNS * 2);
    expect(headAllTurns).toHaveLength(2);

    const chatLogSnapshot = buildPaperMemorySnapshot({
      paperId: PAPER_ID,
      paper: { title: "Synthetic Commuter Paper", assignment_prompt: "Analyze transit schedules." },
      assignment: null,
      autosaveRows: [
        { field_key: CHAT_LOG_KEY, draft_text: JSON.stringify(chatLogRows), updated_at: "2026-12-16T08:00:05.000Z" },
        {
          field_key: CONVERSATION_MEMORY_KEY,
          draft_text: JSON.stringify({ v: 1, turns: memoryCopies, updatedAt: "2026-12-16T08:00:05.000Z" }),
          updated_at: "2026-12-16T08:00:05.000Z",
        },
      ],
    });

    expect(chatLogSnapshot.allTurns).toEqual(headAllTurns);
    expect(chatLogSnapshot.recentTurns).toEqual(headAllTurns.slice(-6));
    const chatLogBlock = formatPaperMemoryBlock(chatLogSnapshot, { query: "evening bus delays", sectionKey: "body1" });
    expect(chatLogBlock.split(studentLine).length - 1).toBe(1);
    expect(chatLogBlock.split(pauLine).length - 1).toBe(1);
    const retrievedChatLog = retrieveRelevantMemory(chatLogSnapshot, { query: "evening bus delays", sectionKey: "body1" });
    expect(retrievedChatLog.recentTurns).toHaveLength(2);
    expect(retrievedChatLog.retrievedTurns).toHaveLength(0);

    // Same check when legacy overlap comes from intake_answers and past_chat:stage1.
    const intakeQ = "What topic do you want to explore first?";
    const intakeA = "Commuter rail schedules and late night study habits.";
    const pastNote = "Campus libraries fill up right after the last train.";
    const intakeSnapshot = buildPaperMemorySnapshot({
      paperId: PAPER_ID,
      paper: { title: "Synthetic Commuter Paper", assignment_prompt: "Analyze transit schedules." },
      assignment: null,
      intakeAnswers: [{ question_text: intakeQ, answer_text: intakeA, created_at: "2026-12-16T07:00:00.000Z" }],
      autosaveRows: [
        {
          field_key: INTAKE_PAST_KEY,
          draft_text: JSON.stringify([{ who: "you", text: pastNote }]),
          updated_at: "2026-12-16T07:01:00.000Z",
        },
        {
          field_key: CONVERSATION_MEMORY_KEY,
          draft_text: JSON.stringify({
            v: 1,
            turns: [
              { id: "cm-q", who: "pau", text: intakeQ, channel: "typed", sectionKey: null, at: "2026-12-16T07:00:00.000Z" },
              { id: "cm-a", who: "student", text: intakeA, channel: "typed", sectionKey: null, at: "2026-12-16T07:00:10.000Z" },
              { id: "cm-past", who: "student", text: pastNote, channel: "typed", sectionKey: null, at: "2026-12-16T07:01:05.000Z" },
            ],
            updatedAt: "2026-12-16T07:01:05.000Z",
          }),
          updated_at: "2026-12-16T07:01:05.000Z",
        },
      ],
    });
    expect(intakeSnapshot.allTurns).toHaveLength(3);
    expect(intakeSnapshot.recentTurns).toHaveLength(3);
    const intakeBlock = formatPaperMemoryBlock(intakeSnapshot, { query: "commuter rail schedules" });
    expect(intakeBlock.split(intakeQ).length - 1).toBe(1);
    expect(intakeBlock.split(intakeA).length - 1).toBe(1);
    expect(intakeBlock.split(pastNote).length - 1).toBe(1);

    // Intentional repeated messages stored inside conversation_memory stay visible even with a legacy overlap.
    const repeatTurn: ConversationTurn = {
      id: "cm-2",
      who: "student",
      text: studentLine,
      channel: "typed",
      sectionKey: "body1",
      at: "2026-12-16T08:01:00.000Z",
    };
    const repeatReply: ConversationTurn = {
      id: "pau_cm-2",
      who: "pau",
      text: "Let us compare the Tuesday and Friday evening buses.",
      channel: "typed",
      sectionKey: "body1",
      at: "2026-12-16T08:01:05.000Z",
    };
    const mixedSnapshot = buildPaperMemorySnapshot({
      paperId: PAPER_ID,
      paper: { title: "Synthetic Commuter Paper", assignment_prompt: "Analyze transit schedules." },
      assignment: null,
      autosaveRows: [
        { field_key: CHAT_LOG_KEY, draft_text: JSON.stringify(chatLogRows), updated_at: "2026-12-16T08:00:05.000Z" },
        {
          field_key: CONVERSATION_MEMORY_KEY,
          draft_text: JSON.stringify({
            v: 1,
            turns: [...memoryCopies, repeatTurn, repeatReply],
            updatedAt: "2026-12-16T08:01:05.000Z",
          }),
          updated_at: "2026-12-16T08:01:05.000Z",
        },
      ],
    });
    expect(mixedSnapshot.allTurns.map((t) => t.id)).toEqual(["chatlog_cl-1", "chatlog_cl-2", "cm-2", "pau_cm-2"]);
    expect(mixedSnapshot.recentTurns.map((t) => t.id)).toEqual(["chatlog_cl-1", "chatlog_cl-2", "cm-2", "pau_cm-2"]);
    const mixedBlock = formatPaperMemoryBlock(mixedSnapshot, { query: "evening bus delays", sectionKey: "body1" });
    expect(mixedBlock.split(studentLine).length - 1).toBe(2);
    expect(mixedBlock.split(pauLine).length - 1).toBe(1);
    expect(mixedBlock.split(repeatReply.text).length - 1).toBe(1);

    // Unrelated legacy turns do not drop repeated turns stored inside conversation_memory.
    const repeatMsg = "Focus on morning commuter trains first.";
    const unrelatedLegacySnapshot = buildPaperMemorySnapshot({
      paperId: PAPER_ID,
      paper: { title: "Synthetic Commuter Paper", assignment_prompt: "Analyze transit schedules." },
      assignment: null,
      intakeAnswers: [{ question_text: "Which angle?", answer_text: "Transit reliability.", created_at: "2026-12-16T06:00:00.000Z" }],
      autosaveRows: [
        {
          field_key: CONVERSATION_MEMORY_KEY,
          draft_text: JSON.stringify({
            v: 1,
            turns: [
              { id: "rep-a", who: "student", text: repeatMsg, channel: "typed", sectionKey: "body1", at: "2026-12-16T08:10:00.000Z" },
              { id: "rep-b", who: "student", text: repeatMsg, channel: "typed", sectionKey: "body1", at: "2026-12-16T08:11:00.000Z" },
              { id: "pau_rep-b", who: "pau", text: "First reply on morning trains.", channel: "typed", sectionKey: "body1", at: "2026-12-16T08:11:05.000Z" },
              { id: "rep-c", who: "student", text: repeatMsg, channel: "typed", sectionKey: "body1", at: "2026-12-16T08:12:00.000Z" },
            ],
            updatedAt: "2026-12-16T08:12:00.000Z",
          }),
          updated_at: "2026-12-16T08:12:00.000Z",
        },
      ],
    });
    expect(unrelatedLegacySnapshot.allTurns.map((t) => t.id)).toEqual([
      "intake_q_0",
      "intake_a_0",
      "rep-a",
      "rep-b",
      "pau_rep-b",
      "rep-c",
    ]);
    expect(unrelatedLegacySnapshot.recentTurns.filter((t) => t.text === repeatMsg)).toHaveLength(3);
  });
});
