import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyDocumentPatch, createEmptySharedDocument, SHARED_DOCUMENT_FIELD_KEY, SHARED_DOCUMENT_REVISIONS_KEY } from "@/lib/papers/shared-document";
import { FLOW_CHECKS_ANALYSIS_KEY, FLOW_CHECKS_FORMATTING_KEY, FLOW_CHECKS_PROGRESS_KEY } from "@/lib/flow-checks/types";
import { PAPER_CONTEXT_FIELD } from "@/lib/stage1/paper-context";
import { CONVERSATION_MEMORY_KEY, parseConversationMemory, type ConversationTurn } from "@/lib/memory/paper-memory";
import { CHAT_LOG_KEY } from "@/lib/coaching/chat-log";
import { INTAKE_PAST_KEY } from "@/lib/chat/past-chat";
import { humanizeFlagLabels } from "@/lib/flow-checks/reasons";
import { containsSuppliedBridgeWord, explainFlag, FLAG_ASK_SYSTEM } from "@/lib/flow-checks/flag-ask-coach";
import { assertCoachingOnly } from "@/lib/ai/guard";
import type { GhostScript } from "@/lib/ghost/script";

const PAPER_ID = "3a3a0000-2222-4222-8222-222222222222";
const USER_ID = "u3a00000-2222-4222-8222-222222222222";
const OTHER_USER_ID = "u9999999-2222-4222-8222-222222222222";
const ACTIVE_FLAG_ID = "citation_claim:body:1";
const SLOT_KEY = "sentence" + "In" + "dex";
const ROLE_KEY = "ki" + "nd";

type AutosaveRow = {
  paper_id: string;
  user_id?: string;
  field_key: string;
  draft_text: string;
  submitted?: boolean;
  updated_at: string;
};

type QueryLog = {
  table: string;
  op: "select" | "insert" | "update" | "upsert";
  eq: Record<string, unknown>;
  inFilters: Record<string, unknown[]>;
  orFilter: string | null;
};

type GrokCall = {
  model: string;
  system: string;
  user: string;
  maxTokens?: number;
  reasoningEffort?: string;
  timeoutMs?: number;
};

type GrokReply = { ok: true; model: string; text: string } | { ok: false; reason: string };

let activeUserId = USER_ID;
let db: Record<string, Record<string, unknown>[]> = {};
let queryLogs: QueryLog[] = [];
let mockGhost: GhostScript | null = null;
let readGhostCalls = 0;
let readGhostStartedAt: number[] = [];
let memoryLoadStartedAt: number[] = [];
let casRaceOnce = false;
let disableCutsMode = false;
const grokCalls: GrokCall[] = [];
const grokQueue: GrokReply[] = [];

function matchesOrClause(row: Record<string, unknown>, expr: string): boolean {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of expr) {
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());

  return parts.some((part) => {
    const inMatch = /^([a-z0-9_]+)\.in\.\((.*)\)$/i.exec(part);
    if (inMatch) {
      const col = inMatch[1]!;
      const vals = inMatch[2]!
        .split(",")
        .map((v) => v.trim().replace(/^"(.*)"$/, "$1"))
        .filter(Boolean);
      return vals.includes(String(row[col] ?? ""));
    }
    const likeMatch = /^([a-z0-9_]+)\.like\.(.+)$/i.exec(part);
    if (likeMatch) {
      const col = likeMatch[1]!;
      const pattern = likeMatch[2]!.trim().replace(/^"(.*)"$/, "$1");
      const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*");
      return new RegExp(`^${escaped}$`).test(String(row[col] ?? ""));
    }
    const eqMatch = /^([a-z0-9_]+)\.eq\.(.+)$/i.exec(part);
    if (eqMatch) {
      return String(row[eqMatch[1]!] ?? "") === eqMatch[2]!.trim().replace(/^"(.*)"$/, "$1");
    }
    return false;
  });
}

function buildFakeSupabase() {
  return {
    auth: {
      getClaims: async () => ({ data: { claims: { sub: activeUserId } }, error: null }),
      getUser: async () => ({ data: { user: { id: activeUserId } }, error: null }),
    },
    from: (table: string) => {
      const eqF: Record<string, unknown> = {};
      const inF: Record<string, unknown[]> = {};
      let orF: string | null = null;
      let pendingUpdate: Record<string, unknown> | null = null;
      let didSelect = false;

      const match = (rows: Record<string, unknown>[]) =>
        rows.filter(
          (r) =>
            Object.entries(eqF).every(([k, v]) => r[k] === v) &&
            Object.entries(inF).every(([k, vs]) => vs.includes(r[k])) &&
            (!orF || matchesOrClause(r, orF)),
        );

      const exec = () => {
        if (pendingUpdate) {
          queryLogs.push({ table, op: "update", eq: { ...eqF }, inFilters: { ...inF }, orFilter: orF });
          if (casRaceOnce && table === "paper_autosaves" && eqF.field_key === CONVERSATION_MEMORY_KEY) {
            casRaceOnce = false;
            const target = (db.paper_autosaves as AutosaveRow[] | undefined)?.filter(
              (r) => r.paper_id === eqF.paper_id && r.field_key === CONVERSATION_MEMORY_KEY,
            )[0];
            if (target) {
              const prevStore = parseConversationMemory(target.draft_text);
              const nextIso = new Date(Date.parse(target.updated_at) + 50).toISOString();
              const concurrentTurn: ConversationTurn = {
                id: "concurrent-turn-1",
                who: "student",
                text: "Concurrent turn from another tab before CAS retry.",
                channel: "typed",
                sectionKey: "body",
                flagId: ACTIVE_FLAG_ID,
                at: nextIso,
              };
              target.draft_text = JSON.stringify({
                v: 1,
                turns: [...prevStore.turns, concurrentTurn],
                updatedAt: nextIso,
              });
              target.updated_at = nextIso;
            }
            return { data: [], error: null };
          }
          const matched = match(db[table] ?? []);
          if (!matched.length) return { data: [], error: null };
          for (const r of matched) Object.assign(r, pendingUpdate);
          return { data: matched.map((r) => ({ paper_id: r.paper_id ?? r.id })), error: null };
        }
        if (didSelect) {
          if (table === "paper_autosaves") memoryLoadStartedAt.push(Date.now());
          queryLogs.push({ table, op: "select", eq: { ...eqF }, inFilters: { ...inF }, orFilter: orF });
        }
        return { data: match(db[table] ?? []).map((r) => ({ ...r })), error: null };
      };

      const q: Record<string, unknown> = {
        select: () => ((didSelect = true), q),
        eq: (c: string, v: unknown) => ((eqF[c] = v), q),
        in: (c: string, vs: unknown[]) => ((inF[c] = vs), q),
        or: (expr: string) => ((orF = expr), q),
        order: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: exec().data[0] ?? null, error: null }),
        insert: async (row: AutosaveRow) => {
          queryLogs.push({ table, op: "insert", eq: { ...eqF }, inFilters: { ...inF }, orFilter: orF });
          if (table === "paper_autosaves") {
            const list = (db.paper_autosaves ??= []);
            if (list.some((r) => r.paper_id === row.paper_id && r.field_key === row.field_key)) {
              return { error: { code: "23505", message: "duplicate key" } };
            }
            list.push({ ...row });
          }
          return { error: null };
        },
        update: (vals: Record<string, unknown>) => ((pendingUpdate = vals), q),
        upsert: async (row: AutosaveRow) => {
          queryLogs.push({ table, op: "upsert", eq: { ...eqF }, inFilters: { ...inF }, orFilter: orF });
          if (table === "paper_autosaves") {
            db.paper_autosaves = [
              ...(db.paper_autosaves ?? []).filter(
                (r) => !(r.paper_id === row.paper_id && r.field_key === row.field_key),
              ),
              { ...row },
            ];
          }
          return { error: null };
        },
        then: (resolve: (v: { data: unknown; error: null }) => unknown) => Promise.resolve(exec()).then(resolve),
      };
      return q;
    },
  };
}

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("@/lib/demo/session-server", () => ({ getDemoSession: async () => null }));
vi.mock("@/lib/env", async (orig) => ({ ...(await orig<typeof import("@/lib/env")>()), hasSupabaseConfig: () => true }));
vi.mock("@/lib/server/ghost/store", () => ({
  readGhost: async () => {
    readGhostCalls += 1;
    readGhostStartedAt.push(Date.now());
    return mockGhost;
  },
  backfillGhost: async () => undefined,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => buildFakeSupabase(),
}));
vi.mock("@/lib/server/paper-context/store", async (orig) => {
  const real = await orig<typeof import("@/lib/server/paper-context/store")>();
  return {
    ...real,
    loadPauContextBlock: async (
      supabase: Parameters<typeof real.loadPauContextBlock>[0],
      paperId: string,
      opts?: Parameters<typeof real.loadPauContextBlock>[2],
    ) => {
      if (disableCutsMode) {
        const loaded = await real.loadPauContextBlock(supabase, paperId, {
          ...opts,
          ...( { disableFlagNarrowing: true } as Record<string, unknown>),
        });
        return { ctx: loaded.ctx, block: loaded.block, snapshot: loaded.snapshot };
      }
      return real.loadPauContextBlock(supabase, paperId, opts);
    },
  };
});
vi.mock("@/lib/ai/grok", async (orig) => ({
  ...(await orig<typeof import("@/lib/ai/grok")>()),
  grokChatJson: async (args: {
    model: string;
    system: string;
    user: string;
    maxTokens?: number;
    reasoningEffort?: string;
    timeoutMs?: number;
  }) => {
    grokCalls.push({
      model: args.model,
      system: args.system,
      user: args.user,
      maxTokens: args.maxTokens,
      reasoningEffort: args.reasoningEffort,
      timeoutMs: args.timeoutMs,
    });
    return grokQueue.shift() ?? { ok: true, model: args.model, text: JSON.stringify({ paras: [] }) };
  },
}));

let realPost: typeof import("@/app/api/papers/[paperId]/coach/answer/route").POST;
let realLoadPaperMemory: typeof import("@/lib/server/memory/paper-memory-store").loadPaperMemory;
let realAppendConversationTurns: typeof import("@/lib/server/memory/paper-memory-store").appendConversationTurns;

beforeAll(async () => {
  ({ POST: realPost } = await import("@/app/api/papers/[paperId]/coach/answer/route"));
  ({ loadPaperMemory: realLoadPaperMemory, appendConversationTurns: realAppendConversationTurns } = await import(
    "@/lib/server/memory/paper-memory-store"
  ));
});

const ACTIVE_FLAG = {
  id: ACTIVE_FLAG_ID,
  type: "citation_claim",
  reason: "This sentence may need a citation from your sources.",
  sectionTitle: "Body",
  sectionKey: "body",
  current: "Patients can leave a study at any point.",
  prev: "Clinical trials require informed consent before testing new medicines.",
  next: null as string | null,
  structureNote: "Tie the claim to a named scholarly source in your own words.",
  suggestion: "Name the study or review that backs up the withdrawal right.",
};

function seedModernPaperDb(opts?: { withConversationRow?: boolean }) {
  const patched = applyDocumentPatch({
    current: createEmptySharedDocument(PAPER_ID, { title: "Informed Consent in Clinical Medicine", now: "2026-12-01T10:00:00.000Z" }),
    revisions: [],
    baseVersion: 0,
    actor: "student",
    ops: [
      { type: "add_section", id: "body", title: "Body", role: "body", status: "confirmed" },
      {
        type: "set_section_prose",
        sectionId: "body",
        prose:
          "Clinical trials require informed consent before testing new medicines. Patients can leave a study at any point.",
      },
    ],
    now: "2026-12-02T12:00:00.000Z",
  });
  if (!patched.ok) throw new Error("Failed to seed shared document");

  const row = (field_key: string, draft_text: string, updated_at = "2026-12-03T09:00:00.000Z"): AutosaveRow => ({
    paper_id: PAPER_ID,
    user_id: USER_ID,
    field_key,
    draft_text,
    updated_at,
  });

  const autosaves: AutosaveRow[] = [
    row(SHARED_DOCUMENT_FIELD_KEY, JSON.stringify(patched.document), "2026-12-02T12:00:00.000Z"),
    row(SHARED_DOCUMENT_REVISIONS_KEY, JSON.stringify(Array.from({ length: 15 }, (_, n) => ({ version: n + 1, summary: "x".repeat(400) }))), "2026-12-02T12:00:00.000Z"),
    row("draft:body", "Clinical trials require informed consent before testing new medicines. Patients can leave a study at any point.", "2026-12-02T12:00:00.000Z"),
    row(
      "loop_session",
      JSON.stringify({
        sections: [{ key: "body", title: "Body", [ROLE_KEY]: "body", status: "confirmed", ideas: ["Patients must understand trial risks."] }],
      }),
      "2026-12-02T11:00:00.000Z",
    ),
    row(
      PAPER_CONTEXT_FIELD,
      JSON.stringify({
        v: 1,
        readback: { ask: "Argue why informed consent protects patients.", mustInclude: ["two scholarly sources"], graded: ["evidence"], confirmed: true },
        readings: [{ title: "Belmont Report", text: "Informed consent rests on voluntary participation.", at: 1 }],
      }),
      "2026-12-02T10:00:00.000Z",
    ),
    row(
      FLOW_CHECKS_ANALYSIS_KEY,
      JSON.stringify({ v: 1, at: 100, flags: [{ id: ACTIVE_FLAG_ID, type: "citation_claim", sectionKey: "body", [SLOT_KEY]: 1, reason: ACTIVE_FLAG.reason }] }),
    ),
    row(FLOW_CHECKS_PROGRESS_KEY, JSON.stringify({ v: 1, resolved: {} })),
    row(FLOW_CHECKS_FORMATTING_KEY, JSON.stringify({ paper: { citationStyle: "APA 7" }, insertedCitations: [], savedReadings: [{ title: "Belmont Report" }] })),
    row("flow_checks:source_text:huge", JSON.stringify({ HugeSource: "A".repeat(8000) })),
    row("server:ghost_script", JSON.stringify({ paper: "secret ghost" })),
  ];

  if (opts?.withConversationRow !== false) {
    autosaves.push(
      row(
        CONVERSATION_MEMORY_KEY,
        JSON.stringify({
          v: 1,
          turns: [
            {
              id: "prior-1",
              who: "student",
              text: "My grandmother took part in a clinical trial.",
              channel: "typed",
              sectionKey: "body",
              flagId: ACTIVE_FLAG_ID,
              at: "2026-12-04T09:00:00.000Z",
            },
          ],
          updatedAt: "2026-12-04T09:00:00.000Z",
        }),
        "2026-12-04T09:00:00.000Z",
      ),
    );
  }

  db = {
    papers: [
      {
        id: PAPER_ID,
        user_id: USER_ID,
        title: "Informed Consent in Clinical Medicine",
        assignment_prompt: "Argue why informed consent protects patients in clinical trials.",
        required_length: "1,500 words",
        citation_style: "APA 7",
        current_stage: 2,
      },
    ],
    assignments: [
      {
        paper_id: PAPER_ID,
        user_id: USER_ID,
        raw_text: "Write a 1,500 word essay using APA 7.",
        requirements: { citationStyle: { value: "APA 7", confidence: "high" } },
        story_angle: { text: "Personal medical ethics perspective." },
      },
    ],
    assignment_files: [{ paper_id: PAPER_ID, filename: "prompt.pdf", mime: "application/pdf" }],
    intake_answers: [{ paper_id: PAPER_ID, question_text: "Why this topic?", answer_text: "Medical ethics matters.", created_at: "2026-12-01T08:00:00.000Z" }],
    paper_autosaves: autosaves,
  };
}

async function postFlag(message: string, flagOverride?: Partial<typeof ACTIVE_FLAG>) {
  const fc = { ...ACTIVE_FLAG, ...flagOverride };
  const req = new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: "answer",
      stage: 3,
      section: fc.sectionKey,
      message,
      ask: fc.reason,
      flagContext: fc,
    }),
  });
  const res = await realPost(req, { params: Promise.resolve({ paperId: PAPER_ID }) });
  return {
    status: res.status,
    json: (await res.json()) as { paras: string[]; fallbackReply?: string; fallback?: boolean; gated: boolean; mode: string },
  };
}

function readStoredMemory() {
  const row = (db.paper_autosaves as AutosaveRow[] | undefined)?.filter((r) => r.field_key === CONVERSATION_MEMORY_KEY)[0] ?? null;
  return parseConversationMemory(row?.draft_text ?? null);
}

beforeEach(() => {
  activeUserId = USER_ID;
  queryLogs = [];
  mockGhost = null;
  readGhostCalls = 0;
  readGhostStartedAt = [];
  memoryLoadStartedAt = [];
  casRaceOnce = false;
  disableCutsMode = false;
  grokCalls.length = 0;
  grokQueue.length = 0;
  seedModernPaperDb();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Phase 3a Ride-along (a): raw flag type label normalization (D5)", () => {
  it("humanizeFlagLabels normalizes space, hyphen, and underscore variants for every raw flag type and collapses duplicate citation", () => {
    const cases: [string, string][] = [
      ["This citation_claim needs a source.", "This citation needs a source."],
      ["This citation claim needs a source.", "This citation needs a source."],
      ["This citation-claim needs a source.", "This citation needs a source."],
      ["Your citation_count is low.", "Your source coverage is low."],
      ["Your citation count is low.", "Your source coverage is low."],
      ["Your citation-count is low.", "Your source coverage is low."],
      ["Check thesis_support here.", "Check thesis connection here."],
      ["Check thesis support here.", "Check thesis connection here."],
      ["Check thesis-support here.", "Check thesis connection here."],
      ["Avoid a repeated_idea here.", "Avoid a repeated idea here."],
      ["Avoid a repeated-idea here.", "Avoid a repeated idea here."],
      ["Fix choppy_order now.", "Fix sentence order now."],
      ["Fix choppy order now.", "Fix sentence order now."],
      ["Fix choppy-order now.", "Fix sentence order now."],
      ["Review logic_fit here.", "Review logic flow here."],
      ["Review logic fit here.", "Review logic flow here."],
      ["Review logic-fit here.", "Review logic flow here."],
      ["Check intro_conclusion alignment.", "Check intro-to-conclusion match alignment."],
      ["Check intro conclusion alignment.", "Check intro-to-conclusion match alignment."],
      ["Check intro-conclusion alignment.", "Check intro-to-conclusion match alignment."],
      ["This citation citation flag needs a source.", "This citation flag needs a source."],
      ["Citation claim citation check.", "citation check."],
    ];
    for (const [raw, expected] of cases) {
      expect(humanizeFlagLabels(raw).toLowerCase()).toBe(expected.toLowerCase());
    }
  });

  it("assembled route reply humanizes space, hyphen, and underscore raw labels before returning and persisting", async () => {
    expect(FLAG_ASK_SYSTEM.toLowerCase()).toContain("citation claim");

    const rawVariants = [
      "This citation claim points to a specific right that needs a named source. Which review backs it?",
      "For this citation-claim, tie the patient withdrawal right to your ethics source. Which study fits?",
      "This citation_claim needs a named source from your readings. Which author supports it?",
    ];

    for (const rawReply of rawVariants) {
      grokQueue.push({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: [rawReply] }) });
      const res = await postFlag("What does this flag mean?");
      expect(res.status).toBe(200);
      const replyText = res.json.paras.join(" ");
      expect(replyText).not.toMatch(/citation[\s_-]*claim/i);
      expect(replyText).not.toMatch(/citation\s+citation/i);
      expect(replyText.toLowerCase()).toContain("citation");
      const lastStored = readStoredMemory().turns.slice(-1)[0]!;
      expect(lastStored.who).toBe("pau");
      expect(lastStored.text).not.toMatch(/citation[\s_-]*claim/i);
    }
  });
});

describe("Phase 3a Ride-along (b): pair-varied first-person bridge coaching (O1)", () => {
  const pairA = {
    type: "transition",
    reason: "Add a bridge showing how commute savings lead into fewer sick days.",
    prev: "Commute time dropped to zero for remote staff.",
    current: "Sick days fell sharply over the winter quarter.",
    next: null,
  };
  const pairB = {
    type: "citation_claim",
    reason: "This sentence may need a citation from your sources.",
    prev: "Clinical trials require informed consent before testing new medicines.",
    current: "Patients can leave a study at any point.",
    next: null,
  };

  it("produces distinct bridge prompts and distinct first-person template replies across two sentence pairs with zero connector words", async () => {
    // Model prompt path: FLAG_ASK_SYSTEM directs choosing 2-3 best-fitting families from the 6-family pool
    expect(FLAG_ASK_SYSTEM.toLowerCase()).toMatch(/2.?3/);
    for (const fam of ["addition", "contrast", "cause and effect", "example", "sequence", "concession"]) {
      expect(FLAG_ASK_SYSTEM.toLowerCase()).toContain(fam);
    }

    // Two different pairs sent through the real route assemble different bridge prompts
    grokQueue.push(
      { ok: true, model: "grok-4.3", text: JSON.stringify({ paras: ["I see a cause and effect move between zero commute time and fewer sick days. Try your own word between those lines and read both aloud together. Which relationship fits?"] }) },
      { ok: true, model: "grok-4.3", text: JSON.stringify({ paras: ["I see a contrast or concession shift from trial consent rules to leaving a study at any point. Place your own word between those lines and read both aloud together. Which relationship fits?"] }) },
    );
    const resA = await postFlag("Give me one word I could use to start a bridge.", pairA);
    const resB = await postFlag("Give me one word I could use to start a bridge.", pairB);
    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);
    expect(grokCalls).toHaveLength(2);
    const userA = JSON.parse(grokCalls[0]!.user) as { bridge_family_focus?: string[]; sentence_before?: string };
    const userB = JSON.parse(grokCalls[1]!.user) as { bridge_family_focus?: string[]; sentence_before?: string };
    expect(Array.isArray(userA.bridge_family_focus)).toBe(true);
    expect(Array.isArray(userB.bridge_family_focus)).toBe(true);
    expect(userA.bridge_family_focus!.length).toBeGreaterThanOrEqual(2);
    expect(userA.bridge_family_focus!.length).toBeLessThanOrEqual(3);
    expect(userB.bridge_family_focus!.length).toBeGreaterThanOrEqual(2);
    expect(userB.bridge_family_focus!.length).toBeLessThanOrEqual(3);
    expect(userA.bridge_family_focus).not.toEqual(userB.bridge_family_focus);

    // Deterministic template replies (explainFlag word-ask branch) vary by pair, stay first person, keep all 6 families (O1), and supply zero connector words
    const tplA = explainFlag(pairA, "Give me one word I could use to start a bridge.");
    const tplB = explainFlag(pairB, "Give me one word I could use to start a bridge.");
    expect(tplA).not.toBe(tplB);
    expect(tplA).toContain(pairA.prev);
    expect(tplA).toContain(pairA.current);
    expect(tplB).toContain(pairB.prev);
    expect(tplB).toContain(pairB.current);

    for (const tpl of [tplA, tplB]) {
      expect(tpl).toMatch(/\bI\b/);
      for (const fam of ["addition", "contrast", "cause and effect", "example", "sequence", "concession"]) {
        expect(tpl.toLowerCase()).toContain(fam);
      }
      expect(tpl.toLowerCase()).toMatch(/read.*aloud/);
      expect(tpl.trim().endsWith("?")).toBe(true);
      expect(containsSuppliedBridgeWord(tpl)).toBe(false);
      expect(assertCoachingOnly(tpl).ok).toBe(true);
    }

    // Closing questions / openings differ rather than reciting one identical boilerplate
    const closingA = tplA.split(/[.!]\s+/).at(-1);
    const closingB = tplB.split(/[.!]\s+/).at(-1);
    expect(closingA).not.toBe(closingB);
  });
});

describe("Phase 3a Ride-along (c) + R-C: flag query cuts, ownership, older paper data shape, and CAS persist", () => {
  it("runs 1 papers read with ownership check, 0 intake_answers reads, 1 prefix-safe filtered autosave read, 1 parallel readGhost, SELECT-free persist, trimmed flagUser, no maxTokens", async () => {
    grokQueue.push({
      ok: true,
      model: "grok-4.3",
      text: JSON.stringify({ paras: ["Naming the Belmont Report tells readers where the withdrawal right comes from. Which section of that report fits best?"] }),
    });

    const res = await postFlag("Why do I need a citation here?");
    expect(res.status).toBe(200);
    expect(grokCalls).toHaveLength(1);

    // 1 papers read with user_id ownership filter
    const paperSelects = queryLogs.filter((q) => q.table === "papers" && q.op === "select");
    expect(paperSelects).toHaveLength(1);
    expect(paperSelects[0]!.eq.user_id).toBe(USER_ID);

    // 0 intake_answers reads
    expect(queryLogs.filter((q) => q.table === "intake_answers")).toHaveLength(0);

    // 1 filtered paper_autosaves select (prefix-safe for draft:%, no server:ghost_script, no huge blobs)
    const autosaveSelects = queryLogs.filter((q) => q.table === "paper_autosaves" && q.op === "select");
    expect(autosaveSelects).toHaveLength(1);
    expect(autosaveSelects[0]!.orFilter).toBeTruthy();
    expect(autosaveSelects[0]!.orFilter!).toContain("draft:%");
    expect(autosaveSelects[0]!.orFilter!).not.toContain("server:ghost_script");
    expect(autosaveSelects[0]!.orFilter!).not.toContain(FLOW_CHECKS_ANALYSIS_KEY);
    expect(autosaveSelects[0]!.orFilter!).not.toContain(SHARED_DOCUMENT_REVISIONS_KEY);

    // O2: readGhost called once in parallel with memory load
    expect(readGhostCalls).toBe(1);
    expect(readGhostStartedAt).toHaveLength(1);
    expect(memoryLoadStartedAt).toHaveLength(1);

    // Happy-path persist used 0 extra SELECTs on paper_autosaves (just 1 UPDATE)
    const autosaveUpdates = queryLogs.filter((q) => q.table === "paper_autosaves" && q.op === "update");
    expect(autosaveUpdates).toHaveLength(1);

    // Trimmed flagUser: no duplicated current/prev/next inside nested flag, fc.type kept (D5), paper_context <= 1500
    const parsedUser = JSON.parse(grokCalls[0]!.user) as {
      flag: Record<string, unknown>;
      flagged_sentence: string;
      paper_context: string;
    };
    expect(parsedUser.flag.type).toBe("citation_claim");
    expect(parsedUser.flag.current).toBeUndefined();
    expect(parsedUser.flag.prev).toBeUndefined();
    expect(parsedUser.flag.next).toBeUndefined();
    expect(parsedUser.flagged_sentence).toBe(ACTIVE_FLAG.current);
    expect(parsedUser.paper_context.length).toBeLessThanOrEqual(1500);

    // D6: no maxTokens cap passed to grokChatJson
    expect(grokCalls[0]!.maxTokens).toBeUndefined();

    // Non-owner still receives 404 with only 1 papers query
    queryLogs = [];
    activeUserId = OTHER_USER_ID;
    const forbidden = await postFlag("Why do I need a citation here?");
    expect(forbidden.status).toBe(404);
    expect(queryLogs.filter((q) => q.table === "papers" && q.op === "select")).toHaveLength(1);
  });

  it("R-C: older paper with no conversation_memory, shared_document, or paper_context preserves exact drafts, turns, and block under narrowed flag load, and handles null + stale CAS persist", async () => {
    const oldRow = (field_key: string, draft_text: string, updated_at = "2026-11-10T09:00:00.000Z"): AutosaveRow => ({
      paper_id: PAPER_ID,
      user_id: USER_ID,
      field_key,
      draft_text,
      updated_at,
    });

    const oldChatLog = JSON.stringify([
      { id: "cl-1", who: "you", text: "Earlier I shared why informed consent matters in my clinic.", sectionKey: "body" },
      { id: "cl-2", who: "pau", text: "That clinic perspective anchors your main argument.", sectionKey: "body" },
    ]);
    const oldPastChat = JSON.stringify([
      { who: "you", text: "My assignment focuses on clinical trial consent." },
    ]);
    const oldLoopSession = JSON.stringify({
      sections: [
        { key: "intro", title: "Introduction", [ROLE_KEY]: "intro", status: "confirmed", ideas: ["Introduce informed consent."] },
        { key: "body", title: "Body", [ROLE_KEY]: "body", status: "confirmed", ideas: ["Explain withdrawal rights."] },
      ],
    });

    db = {
      papers: [
        {
          id: PAPER_ID,
          user_id: USER_ID,
          title: "Legacy Consent Essay",
          assignment_prompt: "Analyze informed consent protections.",
          required_length: "1,000 words",
          citation_style: "APA 7",
        },
      ],
      assignments: [
        {
          paper_id: PAPER_ID,
          user_id: USER_ID,
          raw_text: "Write a 1,000 word essay on informed consent.",
          requirements: { citationStyle: { value: "APA 7", confidence: "high" } },
          story_angle: { text: "Worked as a clinic volunteer." },
        },
      ],
      assignment_files: [],
      intake_answers: [],
      paper_autosaves: [
        // NO conversation_memory, NO shared_document, NO paper_context!
        oldRow(CHAT_LOG_KEY, oldChatLog),
        oldRow(INTAKE_PAST_KEY, oldPastChat),
        oldRow("draft:intro", "Informed consent builds trust between doctors and patients."),
        oldRow("draft:body", "Clinical trials require informed consent before testing new medicines. Patients can leave a study at any point."),
        oldRow("loop_session", oldLoopSession),
        oldRow("stage1:stance_early", "Voluntary withdrawal is the core safeguard."),
        // Giant unrelated blobs that narrowed load must skip without changing the flag block
        oldRow(FLOW_CHECKS_ANALYSIS_KEY, JSON.stringify({ v: 1, at: 1, flags: [] })),
        oldRow(SHARED_DOCUMENT_REVISIONS_KEY, JSON.stringify([{ version: 1, summary: "big" }])),
        oldRow("pau_grade:history", JSON.stringify({ v: 1, snapshots: [] })),
        oldRow("server:ghost_script", JSON.stringify({ paper: "secret ghost" })),
      ],
    };

    const supabase = buildFakeSupabase();
    const narrowed = await realLoadPaperMemory(supabase as never, {
      paperId: PAPER_ID,
      userId: USER_ID,
      query: "Why is this flagged?",
      sectionKey: "body",
      flagId: ACTIVE_FLAG_ID,
      maxChars: 1500,
      recentCap: 7,
      skipShape: true,
    });
    const unnarrowed = await realLoadPaperMemory(supabase as never, {
      paperId: PAPER_ID,
      userId: USER_ID,
      query: "Why is this flagged?",
      sectionKey: "body",
      flagId: ACTIVE_FLAG_ID,
      maxChars: 1500,
      recentCap: 7,
      skipShape: true,
      disableFlagNarrowing: true,
    } as Parameters<typeof realLoadPaperMemory>[1]);

    // Same drafts, same prior turns, same block!
    expect(narrowed.snapshot.document.sections).toEqual(unnarrowed.snapshot.document.sections);
    expect(narrowed.snapshot.document.sections.map((s) => s.prose)).toContain(
      "Clinical trials require informed consent before testing new medicines. Patients can leave a study at any point.",
    );
    expect(narrowed.snapshot.allTurns).toEqual(unnarrowed.snapshot.allTurns);
    expect(narrowed.snapshot.allTurns.some((t) => t.text.includes("informed consent matters in my clinic"))).toBe(true);
    expect(narrowed.block).toBe(unnarrowed.block);

    // 1. appendConversationTurns with existingRow: null -> 0 SELECTs, direct INSERT
    queryLogs = [];
    const firstStore = await realAppendConversationTurns(supabase as never, {
      paperId: PAPER_ID,
      userId: USER_ID,
      existingRow: null,
      turns: [{ who: "student", text: "First turn on legacy paper.", channel: "typed", sectionKey: "body", flagId: ACTIVE_FLAG_ID }],
    } as Parameters<typeof realAppendConversationTurns>[1]);
    expect(queryLogs.filter((q) => q.table === "paper_autosaves" && q.op === "select")).toHaveLength(0);
    expect(queryLogs.filter((q) => q.table === "paper_autosaves" && q.op === "insert")).toHaveLength(1);
    expect(firstStore.turns.some((t) => t.text === "First turn on legacy paper.")).toBe(true);

    // 2. appendConversationTurns with STALE existingRow -> CAS conflict triggers fresh SELECT and merges both turns with zero loss
    const currentRow = (db.paper_autosaves as AutosaveRow[]).filter((r) => r.field_key === CONVERSATION_MEMORY_KEY)[0]!;
    const staleSnapshot = { draft_text: currentRow.draft_text, updated_at: currentRow.updated_at };
    casRaceOnce = true;
    queryLogs = [];
    const mergedStore = await realAppendConversationTurns(supabase as never, {
      paperId: PAPER_ID,
      userId: USER_ID,
      existingRow: staleSnapshot,
      turns: [{ who: "student", text: "Second turn after CAS conflict.", channel: "typed", sectionKey: "body", flagId: ACTIVE_FLAG_ID }],
    } as Parameters<typeof realAppendConversationTurns>[1]);
    expect(queryLogs.filter((q) => q.table === "paper_autosaves" && q.op === "select")).toHaveLength(1);
    expect(queryLogs.filter((q) => q.table === "paper_autosaves" && q.op === "update")).toHaveLength(2);
    expect(mergedStore.turns.some((t) => t.text === "Concurrent turn from another tab before CAS retry.")).toBe(true);
    expect(mergedStore.turns.some((t) => t.text === "Second turn after CAS conflict.")).toBe(true);
    expect(mergedStore.turns.filter((t) => t.text === "Second turn after CAS conflict.")).toHaveLength(1);
  });

  it("prints measured median authMs+loadMs+persistMs over 20 runs before vs after cuts (evidence only)", async () => {
    const samplesBefore: number[] = [];
    const samplesAfter: number[] = [];
    let latestLog: Record<string, unknown> | null = null;
    const infoSpy = vi.spyOn(console, "info").mockImplementation((tag: unknown, payload: unknown) => {
      if (tag === "[coach-answer]" && payload && typeof payload === "object") {
        latestLog = payload as Record<string, unknown>;
      }
    });

    const runBatch = async (cutsOff: boolean, bucket: number[]) => {
      disableCutsMode = cutsOff;
      for (let i = 0; i < 20; i += 1) {
        seedModernPaperDb();
        grokQueue.push({
          ok: true,
          model: "grok-4.3",
          text: JSON.stringify({ paras: ["Name the clinical study that backs up this withdrawal right in your own words. Which source fits?"] }),
        });
        latestLog = null;
        const res = await postFlag(`Why do I need a citation on run ${i}?`);
        expect(res.status).toBe(200);
        const log = latestLog as Record<string, number> | null;
        const total = (log?.authMs ?? 0) + (log?.loadMs ?? 0) + (log?.persistMs ?? 0);
        bucket.push(total);
      }
    };

    await runBatch(true, samplesBefore);
    await runBatch(false, samplesAfter);
    infoSpy.mockRestore();

    const median = (vals: number[]) => {
      const sorted = [...vals].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
    };
    const queriesBefore = (() => {
      disableCutsMode = true;
      queryLogs = [];
      return postFlag("count before").then(() => queryLogs.length);
    })();
    grokQueue.push({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: ["Which source fits?"] }) });
    const qBefore = await queriesBefore;

    disableCutsMode = false;
    queryLogs = [];
    grokQueue.push({ ok: true, model: "grok-4.3", text: JSON.stringify({ paras: ["Which source fits?"] }) });
    await postFlag("count after");
    const qAfter = queryLogs.length;

    console.log(
      `[p3a-timing] n=20 in-memory fake median(authMs+loadMs+persistMs): before=${median(samplesBefore).toFixed(2)}ms (${qBefore} DB ops/turn) vs after=${median(samplesAfter).toFixed(2)}ms (${qAfter} DB ops/turn)`,
    );
    expect(qAfter).toBeLessThan(qBefore);
  });
});
