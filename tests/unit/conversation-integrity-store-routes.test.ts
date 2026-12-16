import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONVERSATION_MEMORY_KEY,
  ConversationMemoryError,
  MAX_STORED_TURN_CHARS,
  MAX_STUDENT_MESSAGE_CHARS,
  buildPaperMemorySnapshot,
  formatPaperMemoryBlock,
  parseConversationMemory,
} from "@/lib/memory/paper-memory";
import { recentConversationForPrompt } from "@/lib/coach/continuous-progress";

const PAPER_ID = "11111111-2222-4333-8444-555555555555";
const OWNER_ID = "user-owner-synthetic";
const OTHER_USER_ID = "user-other-synthetic";

type FakeRow = Record<string, unknown>;

type FakeDbState = {
  papers: FakeRow[];
  assignments: FakeRow[];
  assignment_files: FakeRow[];
  intake_answers: FakeRow[];
  paper_autosaves: FakeRow[];
  readError: { code: string; message: string } | null;
  insertError: { code: string; message: string } | null;
  updateError: { code: string; message: string } | null;
  alwaysCasConflict: boolean;
  casConflictCount: number;
  insertRace23505Once: boolean;
  upsertCalls: number;
  insertCalls: number;
  updateCalls: number;
  selectCalls: number;
};

let dbState: FakeDbState;
let activeAuthUserId = OWNER_ID;
let streamReplyMode: "ok" | "throw" = "ok";
let jsonReplyMode: "ok" | "throw" = "ok";
let openerText = "Synthetic opener about your draft structure.";

function resetDb(overrides?: Partial<FakeDbState>) {
  activeAuthUserId = OWNER_ID;
  streamReplyMode = "ok";
  jsonReplyMode = "ok";
  openerText = "Synthetic opener about your draft structure.";
  dbState = {
    papers: [
      {
        id: PAPER_ID,
        user_id: OWNER_ID,
        title: "Synthetic Paper Title",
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
    paper_autosaves: [],
    readError: null,
    insertError: null,
    updateError: null,
    alwaysCasConflict: false,
    casConflictCount: 0,
    insertRace23505Once: false,
    upsertCalls: 0,
    insertCalls: 0,
    updateCalls: 0,
    selectCalls: 0,
    ...overrides,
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
      getClaims: async () => ({ data: { claims: { sub: activeAuthUserId } }, error: null }),
      getUser: async () => ({ data: { user: activeAuthUserId ? { id: activeAuthUserId } : null }, error: null }),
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

      const execSelect = () => {
        if (table === "paper_autosaves") {
          dbState.selectCalls += 1;
          if (dbState.readError) return { data: null, error: dbState.readError };
        }
        return { data: matches(tableRows(table)), error: null };
      };

      const execUpdate = () => {
        if (table === "paper_autosaves") {
          dbState.updateCalls += 1;
          if (dbState.updateError) return { data: null, error: dbState.updateError };
          if (dbState.alwaysCasConflict) return { data: [], error: null };
          if (dbState.casConflictCount > 0 && filters.field_key === CONVERSATION_MEMORY_KEY) {
            dbState.casConflictCount -= 1;
            const target = dbState.paper_autosaves.filter(
              (r) => r.paper_id === PAPER_ID && r.field_key === CONVERSATION_MEMORY_KEY,
            )[0];
            if (target) {
              const prevStore = JSON.parse(String(target.draft_text)) as { v: 1; turns: unknown[]; updatedAt: string };
              const nextAt = new Date(Date.parse(String(target.updated_at)) + 10).toISOString();
              prevStore.turns.push({
                id: `concurrent_${dbState.casConflictCount}`,
                who: "student",
                text: "Concurrent tab message saved first.",
                channel: "typed",
                sectionKey: null,
                at: nextAt,
              });
              prevStore.updatedAt = nextAt;
              target.draft_text = JSON.stringify(prevStore);
              target.updated_at = nextAt;
            }
            return { data: [], error: null };
          }
        }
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
          if (res.error) return { data: null, error: res.error };
          return { data: Array.isArray(res.data) ? (res.data[0] ?? null) : null, error: null };
        },
        insert: async (row: FakeRow) => {
          if (table === "paper_autosaves") {
            dbState.insertCalls += 1;
            if (dbState.insertError) return { error: dbState.insertError };
            const dup = dbState.paper_autosaves.some(
              (r) => r.paper_id === row.paper_id && r.field_key === row.field_key,
            );
            if (dup) return { error: { code: "23505", message: "duplicate key value violates unique constraint" } };
            if (dbState.insertRace23505Once && row.field_key === CONVERSATION_MEMORY_KEY) {
              dbState.insertRace23505Once = false;
              const raceAt = "2026-12-16T09:00:00.000Z";
              dbState.paper_autosaves.push({
                paper_id: row.paper_id,
                user_id: row.user_id,
                field_key: CONVERSATION_MEMORY_KEY,
                draft_text: JSON.stringify({
                  v: 1,
                  turns: [
                    {
                      id: "race-turn-1",
                      who: "student",
                      text: "Simultaneous initial turn from second request.",
                      channel: "typed",
                      sectionKey: null,
                      at: raceAt,
                    },
                  ],
                  updatedAt: raceAt,
                }),
                submitted: true,
                updated_at: raceAt,
              });
              return { error: { code: "23505", message: "duplicate key value" } };
            }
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
            dbState.upsertCalls += 1;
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
vi.mock("@/lib/server/coach/new-paper-opener", () => ({
  generateNewPaperOpener: async () => openerText,
}));
vi.mock("@/lib/ai/grok", () => ({
  MODEL_FAST: "grok-test-fast",
  grokChatTextStream: async (opts: { onDelta?: (piece: string) => void }) => {
    if (streamReplyMode === "throw") {
      throw new Error("synthetic stream crash");
    }
    const text = "Synthetic coaching reply. What angle feels strongest to you?";
    opts.onDelta?.(text);
    return { ok: true as const, text };
  },
  grokChatText: async () => {
    if (streamReplyMode === "throw") {
      throw new Error("synthetic text crash");
    }
    return { ok: true as const, text: "Synthetic coaching reply. What angle feels strongest to you?" };
  },
  grokChatJson: async (opts: { jsonSchema?: { name?: string } }) => {
    if (jsonReplyMode === "throw") {
      throw new Error("synthetic model json crash");
    }
    if (opts.jsonSchema?.name === "continuous_capture") {
      return { ok: true as const, text: JSON.stringify({ paragraphIntent: "none" }) };
    }
    if (opts.jsonSchema?.name === "coach_flag_ask") {
      return { ok: true as const, text: JSON.stringify({ paras: ["That sentence shifts abruptly. How do these two ideas connect?"] }) };
    }
    return {
      ok: true as const,
      text: JSON.stringify({
        explain: "Synthetic structured coaching reply.",
        readingPoints: [],
        leaderFacts: [],
        question: "Which point do you want to test next?",
      }),
    };
  },
}));

describe("Conversation integrity: storage, concurrency, limits, routes, and ownership", () => {
  beforeEach(() => {
    resetDb();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("refuses to overwrite corrupt conversation records (bad JSON, wrong version, non-array turns, missing updated_at)", async () => {
    const { appendConversationTurns } = await import("@/lib/server/memory/paper-memory-store");
    const cases = [
      { label: "bad json", draft_text: "{broken json", updated_at: "2026-12-16T08:00:00.000Z" },
      { label: "wrong version", draft_text: JSON.stringify({ v: 2, turns: [], updatedAt: "" }), updated_at: "2026-12-16T08:00:00.000Z" },
      { label: "turns not array", draft_text: JSON.stringify({ v: 1, turns: "not-a-list", updatedAt: "" }), updated_at: "2026-12-16T08:00:00.000Z" },
      { label: "missing updated_at", draft_text: JSON.stringify({ v: 1, turns: [], updatedAt: "" }), updated_at: "" },
    ];

    for (const c of cases) {
      resetDb({
        paper_autosaves: [
          {
            paper_id: PAPER_ID,
            user_id: OWNER_ID,
            field_key: CONVERSATION_MEMORY_KEY,
            draft_text: c.draft_text,
            updated_at: c.updated_at,
          },
        ],
      });
      await expect(
        appendConversationTurns(createFakeSupabase() as never, {
          paperId: PAPER_ID,
          userId: OWNER_ID,
          turns: [{ who: "student", text: "Synthetic turn.", channel: "typed" }],
        }),
      ).rejects.toMatchObject({ code: "corrupt_record" });
      expect(dbState.insertCalls, c.label).toBe(0);
      expect(dbState.updateCalls, c.label).toBe(0);
      expect(dbState.upsertCalls, c.label).toBe(0);
      expect(dbState.paper_autosaves[0]?.draft_text, c.label).toBe(c.draft_text);
    }
  });

  it("preserves single malformed turns untouched on write while reader skips them for Pau context", async () => {
    const { appendConversationTurns } = await import("@/lib/server/memory/paper-memory-store");
    const malformedA = { id: "bad-1", who: "system", text: "Unusual speaker entry", extra: 42 };
    const malformedB = { id: "bad-2", who: "student" };
    const malformedC = "raw-legacy-entry";
    const validExisting = {
      id: "ok-1",
      who: "student",
      text: "  Existing padded line\n\nSecond line.",
      channel: "typed",
      sectionKey: null,
      at: "2026-12-16T08:00:00.000Z",
    };
    resetDb({
      paper_autosaves: [
        {
          paper_id: PAPER_ID,
          user_id: OWNER_ID,
          field_key: CONVERSATION_MEMORY_KEY,
          draft_text: JSON.stringify({
            v: 1,
            turns: [validExisting, malformedA, malformedB, malformedC, null],
            updatedAt: "2026-12-16T08:00:00.000Z",
          }),
          updated_at: "2026-12-16T08:00:00.000Z",
        },
      ],
    });

    const store = await appendConversationTurns(createFakeSupabase() as never, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      turns: [{ id: "ok-2", who: "pau", text: "New reply preserved cleanly.", channel: "typed" }],
    });

    const rawSaved = JSON.parse(String(dbState.paper_autosaves[0]?.draft_text)) as { turns: unknown[] };
    expect(rawSaved.turns).toHaveLength(6);
    expect(rawSaved.turns[0]).toEqual(validExisting);
    expect(rawSaved.turns[1]).toEqual(malformedA);
    expect(rawSaved.turns[2]).toEqual(malformedB);
    expect(rawSaved.turns[3]).toEqual(malformedC);
    expect(rawSaved.turns[4]).toBeNull();
    expect(rawSaved.turns[5]).toMatchObject({ id: "ok-2", who: "pau", text: "New reply preserved cleanly." });

    // Reader skips malformed turns safely for prompting.
    expect(store.turns.map((t) => t.id)).toEqual(["ok-1", "ok-2"]);
    expect(parseConversationMemory(String(dbState.paper_autosaves[0]?.draft_text)).turns.map((t) => t.id)).toEqual([
      "ok-1",
      "ok-2",
    ]);
  });

  it("throws explicit read_failed error on failed database reads and never treats failure as empty", async () => {
    const { appendConversationTurns, loadPaperMemory } = await import("@/lib/server/memory/paper-memory-store");
    resetDb({
      readError: { code: "08006", message: "connection failure" },
    });

    await expect(
      appendConversationTurns(createFakeSupabase() as never, {
        paperId: PAPER_ID,
        userId: OWNER_ID,
        turns: [{ who: "student", text: "Synthetic turn.", channel: "typed" }],
      }),
    ).rejects.toMatchObject({ code: "read_failed" });
    expect(dbState.insertCalls).toBe(0);
    expect(dbState.updateCalls).toBe(0);
    expect(dbState.upsertCalls).toBe(0);

    const loaded = await loadPaperMemory(createFakeSupabase() as never, { paperId: PAPER_ID, userId: OWNER_ID });
    expect(loaded.conversationRow).toBeUndefined();
  });

  it("throws write_failed on failed inserts and updates and logs diagnostics without student text", async () => {
    const { appendConversationTurns } = await import("@/lib/server/memory/paper-memory-store");
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const secretPhrase = "SYNTHETIC_PRIVATE_DRAFT_TOKEN_9876";

    // Failed insert
    resetDb({ insertError: { code: "53300", message: "too many connections" } });
    await expect(
      appendConversationTurns(createFakeSupabase() as never, {
        paperId: PAPER_ID,
        userId: OWNER_ID,
        turns: [{ who: "student", text: secretPhrase, channel: "typed" }],
      }),
    ).rejects.toMatchObject({ code: "write_failed" });

    // Failed update
    resetDb({
      paper_autosaves: [
        {
          paper_id: PAPER_ID,
          user_id: OWNER_ID,
          field_key: CONVERSATION_MEMORY_KEY,
          draft_text: JSON.stringify({ v: 1, turns: [], updatedAt: "2026-12-16T08:00:00.000Z" }),
          updated_at: "2026-12-16T08:00:00.000Z",
        },
      ],
      updateError: { code: "40001", message: "serialization failure" },
    });
    await expect(
      appendConversationTurns(createFakeSupabase() as never, {
        paperId: PAPER_ID,
        userId: OWNER_ID,
        turns: [{ who: "student", text: secretPhrase, channel: "typed" }],
      }),
    ).rejects.toMatchObject({ code: "write_failed" });

    const serializedLogs = JSON.stringify(errSpy.mock.calls);
    expect(serializedLogs).toContain(PAPER_ID);
    expect(serializedLogs).not.toContain(secretPhrase);
  });

  it("throws conflict_exhausted after 8 CAS retries without performing an unconditional fallback upsert", async () => {
    const { appendConversationTurns } = await import("@/lib/server/memory/paper-memory-store");
    const initialRaw = JSON.stringify({
      v: 1,
      turns: [{ id: "keep-1", who: "student", text: "Existing safe turn.", channel: "typed", sectionKey: null, at: "2026-12-16T08:00:00.000Z" }],
      updatedAt: "2026-12-16T08:00:00.000Z",
    });
    resetDb({
      paper_autosaves: [
        {
          paper_id: PAPER_ID,
          user_id: OWNER_ID,
          field_key: CONVERSATION_MEMORY_KEY,
          draft_text: initialRaw,
          updated_at: "2026-12-16T08:00:00.000Z",
        },
      ],
      alwaysCasConflict: true,
    });

    await expect(
      appendConversationTurns(createFakeSupabase() as never, {
        paperId: PAPER_ID,
        userId: OWNER_ID,
        turns: [{ who: "student", text: "Contended turn.", channel: "typed" }],
      }),
    ).rejects.toMatchObject({ code: "conflict_exhausted", attempts: 8 });

    expect(dbState.updateCalls).toBe(8);
    expect(dbState.upsertCalls).toBe(0);
    expect(dbState.paper_autosaves[0]?.draft_text).toBe(initialRaw);
  });

  it("handles simultaneous submissions across 23505 insert races and CAS retries without dropping turns", async () => {
    const { appendConversationTurns } = await import("@/lib/server/memory/paper-memory-store");
    resetDb({ insertRace23505Once: true });

    const afterInsertRace = await appendConversationTurns(createFakeSupabase() as never, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      turns: [{ id: "turn-a", who: "student", text: "First concurrent message.", channel: "typed" }],
    });
    expect(afterInsertRace.turns.map((t) => t.id)).toEqual(["race-turn-1", "turn-a"]);

    dbState.casConflictCount = 1;
    const afterCasRace = await appendConversationTurns(createFakeSupabase() as never, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      turns: [{ id: "turn-b", who: "student", text: "Second concurrent message.", channel: "typed" }],
    });
    expect(afterCasRace.turns.map((t) => t.id)).toEqual(["race-turn-1", "turn-a", "concurrent_0", "turn-b"]);
    expect(dbState.upsertCalls).toBe(0);
  });

  it("skips duplicate retries with the same id while keeping intentional repeated messages with new ids", async () => {
    const { appendConversationTurns } = await import("@/lib/server/memory/paper-memory-store");
    const supabase = createFakeSupabase();
    const sharedText = "Yes, let us keep that example.";

    await appendConversationTurns(supabase as never, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      turns: [{ id: "client-uuid-1", who: "student", text: sharedText, channel: "typed" }],
    });

    // Retry with same id -> skipped.
    const afterRetry = await appendConversationTurns(supabase as never, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      turns: [{ id: "client-uuid-1", who: "student", text: sharedText, channel: "typed" }],
    });
    expect(afterRetry.turns).toHaveLength(1);

    // Intentional second submission of identical words with new id -> kept.
    const afterIntentionalRepeat = await appendConversationTurns(supabase as never, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      turns: [{ id: "client-uuid-2", who: "student", text: sharedText, channel: "typed" }],
    });
    expect(afterIntentionalRepeat.turns).toHaveLength(2);
    expect(afterIntentionalRepeat.turns.map((t) => t.id)).toEqual(["client-uuid-1", "client-uuid-2"]);
  });

  it("rejects over-limit messages explicitly on server and storage while keeping prompt budget at 5000 chars", async () => {
    const { POST } = await import("@/app/api/papers/[paperId]/coach/answer/route");
    const { appendConversationTurns } = await import("@/lib/server/memory/paper-memory-store");

    // Server rejects > 2000 chars cleanly with 400.
    const over2k = "a".repeat(MAX_STUDENT_MESSAGE_CHARS + 1);
    const res = await POST(
      new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "answer", stage: 2, message: over2k }),
      }),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );
    expect(res.status).toBe(400);
    const errJson = (await res.json()) as { code?: string; maxChars?: number; error?: string };
    expect(errJson.code).toBe("message_too_long");
    expect(errJson.maxChars).toBe(MAX_STUDENT_MESSAGE_CHARS);
    expect(dbState.paper_autosaves).toHaveLength(0);

    // Storage stores long turns (> 6000 chars) in full without cutting, and rejects > MAX_STORED_TURN_CHARS explicitly.
    const longText = "Long paragraph content. ".repeat(320); // ~7,680 chars (> 6,000, < 50,000)
    const saved = await appendConversationTurns(createFakeSupabase() as never, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      turns: [{ id: "long-1", who: "pau", text: longText, channel: "typed" }],
    });
    expect(saved.turns[0]?.text).toBe(longText);
    expect(saved.turns[0]?.text.length).toBe(longText.length);

    // Prompt builders clip long turns only at prompt-build time and keep the 5,000-char memory block budget.
    const promptTurns = recentConversationForPrompt(saved.turns);
    expect(promptTurns[0]!.text.length).toBeLessThanOrEqual(6000);
    const snapshot = buildPaperMemorySnapshot({
      paperId: PAPER_ID,
      paper: { title: "Synthetic", assignment_prompt: "Prompt" },
      assignment: null,
      autosaveRows: [
        {
          field_key: CONVERSATION_MEMORY_KEY,
          draft_text: String(dbState.paper_autosaves[0]?.draft_text),
        },
      ],
    });
    const memBlock = formatPaperMemoryBlock(snapshot);
    expect(memBlock.length).toBeLessThanOrEqual(6200);

    await expect(
      appendConversationTurns(createFakeSupabase() as never, {
        paperId: PAPER_ID,
        userId: OWNER_ID,
        turns: [{ id: "huge-1", who: "pau", text: "x".repeat(MAX_STORED_TURN_CHARS + 1), channel: "typed" }],
      }),
    ).rejects.toMatchObject({ code: "turn_too_large" });
  });

  it("preserves original whitespace, leading spaces, tabs, and paragraph breaks on write, merge, and reload", async () => {
    const { appendConversationTurns } = await import("@/lib/server/memory/paper-memory-store");
    const formattedFirst = "  - Point one\n\t- Subpoint   with   spaces\n\n\nSecond paragraph.\r\nThird line.";
    const formattedSecond = "    Code block line\n    Second line\n\nTrailing thought.";

    await appendConversationTurns(createFakeSupabase() as never, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      turns: [{ id: "fmt-1", who: "student", text: formattedFirst, channel: "typed" }],
    });

    const afterMerge = await appendConversationTurns(createFakeSupabase() as never, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      turns: [{ id: "fmt-2", who: "student", text: formattedSecond, channel: "typed" }],
    });

    // Existing turn was not re-normalized when merging the second turn.
    expect(afterMerge.turns[0]?.text).toBe(formattedFirst);
    expect(afterMerge.turns[1]?.text).toBe(formattedSecond);

    const rawStored = JSON.parse(String(dbState.paper_autosaves[0]?.draft_text)) as {
      turns: { text: string }[];
    };
    expect(rawStored.turns[0]?.text).toBe(formattedFirst);
    expect(rawStored.turns[1]?.text).toBe(formattedSecond);
  });

  it("persists the student turn when streamed generation fails and avoids duplicates on idempotent retry", async () => {
    const { POST } = await import("@/app/api/papers/[paperId]/coach/answer/route");
    const clientTurnId = "550e8400-e29b-41d4-a716-446655440001";
    const studentMessage = "My thesis focuses on sleep schedules in high schools.";

    streamReplyMode = "throw";
    const failedRes = await POST(
      new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "answer",
          stage: 2,
          message: studentMessage,
          clientTurnId,
          continuous: true,
          stream: true,
        }),
      }),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );
    expect(failedRes.status).toBe(200);
    const failedEvents = (await failedRes.text())
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    const failedDone = failedEvents.filter((e) => e.type === "done")[0]!;
    expect(failedDone.generationFailed).toBe(true);
    expect(failedDone.studentSaved).toBe(true);

    const storedAfterCrash = parseConversationMemory(
      String(dbState.paper_autosaves.filter((r) => r.field_key === CONVERSATION_MEMORY_KEY)[0]?.draft_text ?? ""),
    );
    expect(storedAfterCrash.turns).toHaveLength(1);
    expect(storedAfterCrash.turns[0]).toMatchObject({ id: clientTurnId, who: "student", text: studentMessage });

    // Retry with the same clientTurnId after model recovers -> 1 student turn + 1 pau turn (zero duplicate student turn).
    streamReplyMode = "ok";
    const retryRes = await POST(
      new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "answer",
          stage: 2,
          message: studentMessage,
          clientTurnId,
          continuous: true,
          stream: true,
        }),
      }),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );
    expect(retryRes.status).toBe(200);
    const retryEvents = (await retryRes.text())
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    const retryDone = retryEvents.filter((e) => e.type === "done")[0]!;
    expect(retryDone.conversationSaved).toBe(true);
    expect(Array.isArray(retryDone.paras) && (retryDone.paras as string[]).length > 0).toBe(true);

    const storedAfterRetry = parseConversationMemory(
      String(dbState.paper_autosaves.filter((r) => r.field_key === CONVERSATION_MEMORY_KEY)[0]?.draft_text ?? ""),
    );
    expect(storedAfterRetry.turns.filter((t) => t.who === "student")).toHaveLength(1);
    expect(storedAfterRetry.turns.filter((t) => t.who === "pau")).toHaveLength(1);
    expect(storedAfterRetry.turns[0]?.id).toBe(clientTurnId);
    expect(storedAfterRetry.turns[1]?.id).toBe(`pau_${clientTurnId}`);
  });

  it("surfaces save failures to the application layer on coach/answer (stream & flag) and coach/open without leaking text", async () => {
    const { POST: answerPost } = await import("@/app/api/papers/[paperId]/coach/answer/route");
    const { POST: openPost } = await import("@/app/api/papers/[paperId]/coach/open/route");
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const privateStudentMsg = "SYNTHETIC_SECRET_MESSAGE_1234";

    // 1. Streamed coach/answer when DB insert fails -> reply is delivered, save_error + conversationSaved: false reach caller.
    resetDb({ insertError: { code: "53300", message: "db write unavailable" } });
    const streamRes = await answerPost(
      new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "answer",
          stage: 2,
          message: privateStudentMsg,
          clientTurnId: "550e8400-e29b-41d4-a716-446655440002",
          continuous: true,
          stream: true,
        }),
      }),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );
    expect(streamRes.status).toBe(200);
    const streamEvents = (await streamRes.text())
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(streamEvents.some((e) => e.type === "save_error" && e.code === "write_failed")).toBe(true);
    const doneEvt = streamEvents.filter((e) => e.type === "done")[0]!;
    expect((doneEvt.paras as string[]).length).toBeGreaterThan(0);
    expect(doneEvt.conversationSaved).toBe(false);
    expect(doneEvt.conversationSaveError).toMatchObject({ code: "write_failed" });

    // 2. Non-stream Flag Ask when DB insert fails -> conversationSaved: false reaches caller.
    const flagRes = await answerPost(
      new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "answer",
          stage: 3,
          section: "body1",
          message: privateStudentMsg,
          clientTurnId: "550e8400-e29b-41d4-a716-446655440003",
          flagContext: {
            id: "flag-1",
            type: "transition",
            reason: "Check how this connects.",
            sectionKey: "body1",
            current: "Synthetic sentence.",
          },
        }),
      }),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );
    expect(flagRes.status).toBe(200);
    const flagJson = (await flagRes.json()) as {
      paras: string[];
      conversationSaved?: boolean;
      conversationSaveError?: { code: string };
    };
    expect(flagJson.paras.length).toBeGreaterThan(0);
    expect(flagJson.conversationSaved).toBe(false);
    expect(flagJson.conversationSaveError?.code).toBe("write_failed");

    // 3. coach/open when DB insert fails -> returns 500 saved: false and does NOT claim opener was saved.
    const openRes = await openPost(
      new Request(`http://localhost/api/papers/${PAPER_ID}/coach/open`, { method: "POST" }),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );
    expect(openRes.status).toBe(500);
    const openJson = (await openRes.json()) as { opener: string | null; saved?: boolean };
    expect(openJson.opener).toBeNull();
    expect(openJson.saved).toBe(false);

    // Diagnostic logs must never contain student or Pau text.
    const allLogs = JSON.stringify(errSpy.mock.calls);
    expect(allLogs).toContain(PAPER_ID);
    expect(allLogs).not.toContain(privateStudentMsg);
    expect(allLogs).not.toContain(openerText);
  });

  it("enforces ownership and blocks cross-user reads and appends across store and routes", async () => {
    const { appendConversationTurns, loadPaperMemory } = await import("@/lib/server/memory/paper-memory-store");
    const { POST: answerPost } = await import("@/app/api/papers/[paperId]/coach/answer/route");
    const { POST: openPost } = await import("@/app/api/papers/[paperId]/coach/open/route");

    const ownerSecret = "Owner private synthetic thesis note.";
    resetDb({
      paper_autosaves: [
        {
          paper_id: PAPER_ID,
          user_id: OWNER_ID,
          field_key: CONVERSATION_MEMORY_KEY,
          draft_text: JSON.stringify({
            v: 1,
            turns: [{ id: "own-1", who: "student", text: ownerSecret, channel: "typed", sectionKey: null, at: "2026-12-16T08:00:00.000Z" }],
            updatedAt: "2026-12-16T08:00:00.000Z",
          }),
          updated_at: "2026-12-16T08:00:00.000Z",
        },
      ],
    });

    // Store reader with another userId sees zero owner turns.
    const otherLoaded = await loadPaperMemory(createFakeSupabase() as never, {
      paperId: PAPER_ID,
      userId: OTHER_USER_ID,
    });
    expect(otherLoaded.paperRow).toBeNull();
    expect(otherLoaded.snapshot.allTurns).toHaveLength(0);
    expect(otherLoaded.block).not.toContain(ownerSecret);

    // Store writer with another userId cannot read or overwrite the owner's row (unique key blocks insert, user_id blocks read/update).
    await expect(
      appendConversationTurns(createFakeSupabase() as never, {
        paperId: PAPER_ID,
        userId: OTHER_USER_ID,
        turns: [{ who: "student", text: "Cross-user attempt.", channel: "typed" }],
      }),
    ).rejects.toBeInstanceOf(ConversationMemoryError);
    expect(String(dbState.paper_autosaves[0]?.draft_text)).toContain(ownerSecret);
    expect(String(dbState.paper_autosaves[0]?.draft_text)).not.toContain("Cross-user attempt.");

    // Routes return 404 for a different authenticated user and never leak or write.
    activeAuthUserId = OTHER_USER_ID;
    const ansRes = await answerPost(
      new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "answer", stage: 2, message: "Attempted intrusion" }),
      }),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );
    expect(ansRes.status).toBe(404);

    const openRes = await openPost(
      new Request(`http://localhost/api/papers/${PAPER_ID}/coach/open`, { method: "POST" }),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );
    expect(openRes.status).toBe(404);
    expect(String(dbState.paper_autosaves[0]?.draft_text)).toContain(ownerSecret);
  });
});
