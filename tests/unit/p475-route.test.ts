import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyDocumentPatch,
  createEmptySharedDocument,
  parseSharedDocument,
  SHARED_DOCUMENT_FIELD_KEY,
  SHARED_DOCUMENT_REVISIONS_KEY,
  type DocumentActor,
  type SharedDocumentOp,
  type SharedDocumentRevision,
  type SharedPaperDocument,
} from "@/lib/papers/shared-document";
import { PAPER_CONTEXT_FIELD } from "@/lib/stage1/paper-context";
import type { GhostScript } from "@/lib/ghost/script";

const PAPER_ID = "6a6a0000-1111-4111-8111-111111111111";
const USER_ID = "u6a00000-1111-4111-8111-111111111111";

type Row = Record<string, unknown>;
let fakeDb: {
  papers: Row[];
  assignments: Row[];
  assignment_files: Row[];
  intake_answers: Row[];
  paper_autosaves: Row[];
};
let grokCalls: { model: string; system: string; user: string; conversationId?: string }[] = [];
// The bookkeeping call runs after Pau's reply and reads the same queued turn the reply took.
let lastTurn: { ok: boolean; model?: string; text?: string; reason?: string } | null = null;
// Streaming script: each reply attempt writes its chunks through onDelta, then succeeds or fails.
let streamScript: { chunks: string[]; fail?: boolean }[] = [];
let captureText: string | null = null;
let captureGate: Promise<void> | null = null;
let replyGate: Promise<void> | null = null;
let captureFinished: () => void = () => undefined;
let grokQueue: ({ ok: true; model: string; text: string } | { ok: false; reason: string })[] = [];
let mockGhost: GhostScript | null = null;
let concurrentStudentTitleOnNextPauPatch: string | null = null;

function matchFilters(row: Row, eqs: Record<string, unknown>, ins: Record<string, unknown[]>): boolean {
  for (const [col, val] of Object.entries(eqs)) {
    if (row[col] !== val) return false;
  }
  for (const [col, vals] of Object.entries(ins)) {
    if (!vals.includes(row[col])) return false;
  }
  return true;
}

function buildFakeSupabase() {
  const from = (tableName: string) => {
    const eqs: Record<string, unknown> = {};
    const ins: Record<string, unknown[]> = {};
    let pendingUpdate: Row | null = null;

    const getTable = (): Row[] => {
      if (tableName === "papers") return fakeDb.papers;
      if (tableName === "assignments") return fakeDb.assignments;
      if (tableName === "assignment_files") return fakeDb.assignment_files;
      if (tableName === "intake_answers") return fakeDb.intake_answers;
      if (tableName === "paper_autosaves") return fakeDb.paper_autosaves;
      return [];
    };

    const runSelect = () => getTable().filter((r) => matchFilters(r, eqs, ins));

    const runUpdate = () => {
      const list = getTable();
      const matched: Row[] = [];
      for (const row of list) {
        if (matchFilters(row, eqs, ins)) {
          Object.assign(row, pendingUpdate ?? {});
          matched.push(row);
        }
      }
      return matched;
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: (col: string, val: unknown) => {
        eqs[col] = val;
        return builder;
      },
      in: (col: string, vals: unknown[]) => {
        ins[col] = vals;
        return builder;
      },
      order: () => builder,
      limit: () => builder,
      maybeSingle: async () => {
        const rows = pendingUpdate ? runUpdate() : runSelect();
        return { data: rows[0] ?? null, error: null };
      },
      insert: async (payload: Row) => {
        getTable().push({ ...payload });
        return { error: null };
      },
      update: (patch: Row) => {
        pendingUpdate = patch;
        return builder;
      },
      upsert: async (payload: Row) => {
        const list = getTable();
        if (tableName === "paper_autosaves") {
          let replaced = false;
          for (let pos = 0; pos < list.length; pos += 1) {
            if (list[pos]!.paper_id === payload.paper_id && list[pos]!.field_key === payload.field_key) {
              list[pos] = { ...list[pos], ...payload };
              replaced = true;
              break;
            }
          }
          if (!replaced) list.push({ ...payload });
        } else {
          list.push({ ...payload });
        }
        return { error: null };
      },
      then: (resolve: (val: { data: Row[]; error: null }) => unknown) => {
        const data = pendingUpdate ? runUpdate() : runSelect();
        return Promise.resolve({ data, error: null }).then(resolve);
      },
    };
    return builder;
  };

  return {
    auth: {
      getClaims: async () => ({ data: { claims: { sub: USER_ID } }, error: null }),
    },
    from,
  };
}

function readFakeDoc(paperId: string): { doc: SharedPaperDocument; revisions: SharedDocumentRevision[] } {
  let docRow: Row | null = null;
  let revRow: Row | null = null;
  for (const r of fakeDb.paper_autosaves) {
    if (r.paper_id !== paperId) continue;
    if (r.field_key === SHARED_DOCUMENT_FIELD_KEY) docRow = r;
    if (r.field_key === SHARED_DOCUMENT_REVISIONS_KEY) revRow = r;
  }
  const doc =
    parseSharedDocument(typeof docRow?.draft_text === "string" ? docRow.draft_text : null) ??
    createEmptySharedDocument(paperId);
  let revisions: SharedDocumentRevision[] = [];
  if (typeof revRow?.draft_text === "string") {
    try {
      revisions = JSON.parse(revRow.draft_text) as SharedDocumentRevision[];
    } catch {
      revisions = [];
    }
  }
  return { doc, revisions };
}

function writeFakeDoc(
  paperId: string,
  userId: string,
  doc: SharedPaperDocument,
  revisions: SharedDocumentRevision[],
) {
  const now = new Date().toISOString();
  const upsertRow = (fieldKey: string, text: string) => {
    let hit = false;
    for (let pos = 0; pos < fakeDb.paper_autosaves.length; pos += 1) {
      const r = fakeDb.paper_autosaves[pos]!;
      if (r.paper_id === paperId && r.field_key === fieldKey) {
        fakeDb.paper_autosaves[pos] = { ...r, draft_text: text, updated_at: now };
        hit = true;
        break;
      }
    }
    if (!hit) {
      fakeDb.paper_autosaves.push({
        paper_id: paperId,
        user_id: userId,
        field_key: fieldKey,
        draft_text: text,
        submitted: true,
        updated_at: now,
      });
    }
  };
  upsertRow(SHARED_DOCUMENT_FIELD_KEY, JSON.stringify(doc));
  upsertRow(SHARED_DOCUMENT_REVISIONS_KEY, JSON.stringify(revisions));
}

vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: () => undefined,
}));
vi.mock("@/lib/env", async (orig) => ({
  ...(await orig<typeof import("@/lib/env")>()),
  hasSupabaseConfig: () => true,
}));
vi.mock("@/lib/demo/session-server", () => ({ getDemoSession: async () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => buildFakeSupabase() }));
vi.mock("@/lib/server/ghost/store", () => ({
  readGhost: async () => mockGhost,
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
  loadSharedDocument: async (_supabase: unknown, input: { paperId: string }) => {
    const { doc, revisions } = readFakeDoc(input.paperId);
    return { document: doc, revisions };
  },
  patchSharedDocument: async (
    _supabase: unknown,
    input: {
      paperId: string;
      userId: string;
      baseVersion: number;
      actor: DocumentActor;
      ops: SharedDocumentOp[];
    },
  ) => {
    let { doc, revisions } = readFakeDoc(input.paperId);
    if (input.actor === "pau" && concurrentStudentTitleOnNextPauPatch) {
      const studentTitle = concurrentStudentTitleOnNextPauPatch;
      concurrentStudentTitleOnNextPauPatch = null;
      const race = applyDocumentPatch({
        current: doc,
        revisions,
        baseVersion: doc.version,
        actor: "student",
        ops: [{ type: "set_title", title: studentTitle }],
      });
      if (race.ok) {
        doc = race.document;
        revisions = race.revisions;
        writeFakeDoc(input.paperId, input.userId, doc, revisions);
      }
    }
    const applied = applyDocumentPatch({
      current: doc,
      revisions,
      baseVersion: input.baseVersion,
      actor: input.actor,
      ops: input.ops,
    });
    if (!applied.ok) return applied;
    writeFakeDoc(input.paperId, input.userId, applied.document, applied.revisions);
    return applied;
  },
}));
vi.mock("@/lib/ai/grok", async (orig) => ({
  ...(await orig<typeof import("@/lib/ai/grok")>()),
  // Pau's reply is plain text now: the queued turn's `paras` come back as blank-line separated paragraphs.
  grokChatText: async (args: { model: string; system: string; user: string; conversationId?: string }) => {
    grokCalls.push({ model: args.model, system: args.system, user: args.user, conversationId: args.conversationId });
    const next = grokQueue.shift();
    lastTurn = next ?? null;
    if (!next) return { ok: true, model: args.model, text: "" };
    if (!next.ok) return next;
    try {
      const j = JSON.parse(next.text) as { paras?: string[] };
      return { ...next, text: (j.paras ?? []).join("\n\n") };
    } catch {
      return next;
    }
  },
  grokChatTextStream: async (args: { model: string; system: string; user: string; conversationId?: string; onDelta: (t: string) => void }) => {
    grokCalls.push({ model: args.model, system: args.system, user: args.user, conversationId: args.conversationId });
    const step = streamScript.shift() ?? { chunks: [] };
    for (const [pos, c] of step.chunks.entries()) {
      args.onDelta(c);
      if (pos === 0 && replyGate) await replyGate;
    }
    if (step.fail) return { ok: false, reason: "stream_failed" };
    return { ok: true, model: args.model, text: step.chunks.join("").trim() };
  },
  grokChatJson: async (args: { model: string; system: string; user: string; conversationId?: string; jsonSchema?: { name: string } }) => {
    grokCalls.push({ model: args.model, system: args.system, user: args.user, conversationId: args.conversationId });
    if (args.jsonSchema?.name === "continuous_capture" && captureGate) await captureGate;
    if (args.jsonSchema?.name === "continuous_capture") setTimeout(() => captureFinished(), 0);
    // The bookkeeping call reads the same queued turn without using it up; Pau's reply call takes it.
    if (args.jsonSchema?.name === "continuous_capture") return captureText !== null ? { ok: true, model: args.model, text: captureText } : lastTurn ?? grokQueue[0] ?? { ok: true, model: args.model, text: JSON.stringify({}) };
    return grokQueue.shift() ?? { ok: true, model: args.model, text: JSON.stringify({ paras: [] }) };
  },
}));
vi.mock("@/lib/ai/grok-research", async (orig) => ({
  ...(await orig<typeof import("@/lib/ai/grok-research")>()),
  grokResearch: async () => ({
    ok: true,
    raw: "Got it — noted the updated assignment details.",
    text: "Got it — noted the updated assignment details.",
    sources: [],
    read: [],
    titles: new Map<string, string>(),
    searches: 0,
  }),
}));

function seedSampleDoc(): SharedPaperDocument {
  const base = createEmptySharedDocument(PAPER_ID, { title: "Leadership in Retail Teams", actor: "pau" });
  const patched = applyDocumentPatch({
    current: base,
    revisions: [],
    baseVersion: base.version,
    actor: "pau",
    ops: [
      { type: "add_section", id: "intro", title: "Introduction", role: "intro", status: "open" },
      { type: "add_section", id: "body1", title: "Body 1: Leadership in Action", role: "body", status: "open" },
      { type: "add_section", id: "conclusion", title: "Conclusion", role: "conclusion", status: "open" },
    ],
  });
  if (!patched.ok) throw new Error("Failed to seed doc");
  return patched.document;
}

function resetFakeDb(doc?: SharedPaperDocument) {
  const seeded = doc ?? seedSampleDoc();
  grokCalls = [];
  lastTurn = null;
  streamScript = [];
  captureText = null;
  captureGate = null;
  replyGate = null;
  captureFinished = () => undefined;
  grokQueue = [];
  mockGhost = null;
  concurrentStudentTitleOnNextPauPatch = null;
  fakeDb = {
    papers: [
      {
        id: PAPER_ID,
        user_id: USER_ID,
        title: seeded.title ?? "Leadership in Retail Teams",
        assignment_prompt: "Argue which leadership style works best during change.",
        required_length: "1,000 words",
        due_date: null,
        citation_style: "APA 7",
        course: "BUS 210",
      },
    ],
    assignments: [
      {
        paper_id: PAPER_ID,
        raw_text: "BUS 210 Leadership essay. Write 1,000 words in APA 7 arguing which leadership style works best during change.",
        requirements: {
          schemaVersion: "1.0",
          course: { value: "BUS 210", confidence: 0.9, source: "extracted", confirmed: true },
          topic: { value: "Servant leadership during change", confidence: 0.9, source: "extracted", confirmed: true },
          promptQuestion: { value: "Which leadership style works best during change?", confidence: 0.9, source: "extracted", confirmed: true },
          length: { value: { wordsMin: 1000, wordsMax: 1000, raw: "1,000 words" }, confidence: 0.9, source: "extracted", confirmed: true },
          citationStyle: { value: "APA 7", confidence: 0.9, source: "extracted", confirmed: true },
          formattingRules: { value: ["Double-spaced"], confidence: 0.9, source: "extracted", confirmed: true },
          dueDate: { value: null, confidence: 0, source: "missing", confirmed: false },
          rubricCriteria: { value: [{ name: "Real-world example", weight: 30 }], confidence: 0.9, source: "extracted", confirmed: true },
        },
        story_angle: null,
      },
    ],
    assignment_files: [],
    intake_answers: [],
    paper_autosaves: [
      {
        paper_id: PAPER_ID,
        user_id: USER_ID,
        field_key: SHARED_DOCUMENT_FIELD_KEY,
        draft_text: JSON.stringify(seeded),
        submitted: true,
        updated_at: "2026-12-13T10:00:00.000Z",
      },
      {
        paper_id: PAPER_ID,
        user_id: USER_ID,
        field_key: SHARED_DOCUMENT_REVISIONS_KEY,
        draft_text: JSON.stringify([]),
        submitted: true,
        updated_at: "2026-12-13T10:00:00.000Z",
      },
      {
        paper_id: PAPER_ID,
        user_id: USER_ID,
        field_key: PAPER_CONTEXT_FIELD,
        draft_text: JSON.stringify({
          v: 1,
          northstar: true,
          readback: {
            ask: "Argue which leadership style works best during change.",
            mustInclude: ["1,000 words", "APA 7", "One real-world leader"],
            graded: ["Thesis clarity", "Evidence"],
            confirmed: true,
          },
        }),
        submitted: true,
        updated_at: "2026-12-13T10:00:00.000Z",
      },
    ],
  };
}

beforeEach(() => {
  resetFakeDb();
});


type Ev = { type: string; text?: string; paras?: string[]; activeSectionId?: string | null; document?: SharedPaperDocument };
const postStream = async (message: string, extra: Record<string, unknown> = {}): Promise<Ev[]> => {
  const { POST } = await import("@/app/api/papers/[paperId]/coach/answer/route");
  const res = await POST(
    new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "answer", stage: 2, section: "intro", message, continuous: true, stream: true, ...extra }),
    }),
    { params: Promise.resolve({ paperId: PAPER_ID }) },
  );
  expect(res.status).toBe(200);
  const text = await res.text();
  return text.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Ev);
};
const done = (evs: Ev[]) => evs.filter((e) => e.type === "done")[0]!;
const reply = (evs: Ev[]) => evs.filter((e) => e.type === "reply")[0]!;




// The e3503f53 problem (#470): a paper that already has notes in several sections, and a short line Pau handed back.
function paperWithNotes(): SharedPaperDocument {
  const base = seedSampleDoc();
  const patched = applyDocumentPatch({
    current: base,
    revisions: [],
    baseVersion: base.version,
    actor: "student",
    ops: [
      { type: "set_section_notes", sectionId: "intro", notes: [{ id: "n_i1", text: "Cars take up too much room in the city.", addressed: false, tone: "idea" }, { id: "n_i2", text: "Start with a story about my commute.", addressed: true }] },
      { type: "set_section_notes", sectionId: "body1", notes: [{ id: "n_b1", text: "Bike lanes cost less than new roads.", addressed: false, tone: "direction" }] },
      { type: "insert_sentence", sectionId: "conclusion", insertAt: 0, text: "Cities work better when people can choose how to move." },
    ],
  });
  if (!patched.ok) throw new Error("seed failed");
  return patched.document;
}
const notesIn = (d: SharedPaperDocument) => d.sections.flatMap((x) => x.notes.map((n) => `${x.id}:${n.text}`));
const LINE = "Bikes are sort of nice.";

describe("#470: a short line handed back is kept on a paper that already has notes", () => {
  for (const [label, capture] of [
    ["the bookkeeping said none", { paragraphIntent: "none" }],
    ["the bookkeeping said clarify", { paragraphIntent: "clarify", targetSectionId: "body1" }],
    ["the bookkeeping said brainstorm_note", { paragraphIntent: "brainstorm_note", targetSectionId: "body1" }],
    ["the bookkeeping said paper_sentence but gave no verifiable text", { paragraphIntent: "paper_sentence", targetSectionId: "body1", studentTextToPlace: "Bikes are nice." }],
    ["the bookkeeping settled an older note and nothing else", { paragraphIntent: "none", noteUpdates: [{ action: "settle_direction", sectionId: "body1", noteId: "n_b1", text: "" }] }],
    ["the bookkeeping call returned nothing usable", {}],
  ] as const) {
    it(`saves it as an idea note when ${label}`, async () => {
      resetFakeDb(paperWithNotes());
      streamScript.push({ chunks: ["Bikes are a fun place to start. Want to say why?"] });
      captureText = JSON.stringify(capture);
      const infos: unknown[][] = [];
      const spy = vi.spyOn(console, "info").mockImplementation((...a: unknown[]) => void infos.push(a));
      const evs = await postStream(LINE, { section: "Body 1: Leadership in Action" });
      spy.mockRestore();
      const d = (evs.filter((e) => e.type === "done")[0] as { document?: SharedPaperDocument }).document ?? readFakeDoc(PAPER_ID).doc;
      expect(notesIn(d).filter((n) => n.endsWith(LINE))).toHaveLength(1);
      // Every line's decision and its reason are logged, so a walk shows why it was kept or dropped.
      const logged = infos.filter((a) => a[0] === "[capture]")[0]?.[1] as { outcome?: string; reason?: string; intent?: string } | undefined;
      expect(logged?.outcome).toBe("note_added");
      expect(typeof logged?.reason).toBe("string");
    });
  }

  it("logs a dropped line with the reason (a question is not saved)", async () => {
    resetFakeDb(paperWithNotes());
    streamScript.push({ chunks: ["Good question. Bikes are cheaper than cars."] });
    captureText = JSON.stringify({ paragraphIntent: "none" });
    const infos: unknown[][] = [];
    const spy = vi.spyOn(console, "info").mockImplementation((...a: unknown[]) => void infos.push(a));
    await postStream("Why are bikes cheaper than cars?", { section: "Introduction" });
    spy.mockRestore();
    const logged = infos.filter((a) => a[0] === "[capture]")[0]?.[1] as { outcome?: string; reason?: string } | undefined;
    expect(logged?.outcome).toBe("dropped");
    expect(logged?.reason).toBe("question");
  });
});

describe("#475: Pau sees what the app saved from the student's recent messages", () => {
  it("the next turn's input lists the line saved from the turn before, with where it went", async () => {
    resetFakeDb(paperWithNotes());
    const SAID = "Bikes are great for short trips around town.";
    streamScript.push({ chunks: ["That's a good start. Which trips do you mean?"] });
    captureText = JSON.stringify({ paragraphIntent: "brainstorm_note", targetSectionId: "body1" });
    await postStream(SAID, { section: "Body 1: Leadership in Action" });
    streamScript.push({ chunks: ["Okay, building on that."] });
    captureText = JSON.stringify({ paragraphIntent: "none" });
    grokCalls.length = 0;
    await postStream("Mostly to school and the store.", { section: "Body 1: Leadership in Action" });
    const reply = grokCalls.map((c) => JSON.parse(c.user) as { skeleton?: { saved_from_recent_messages?: { section: string; as: string; text: string }[] } }).filter((u) => "skeleton" in u && "conversation" in u && !("pau_reply" in u))[0]!;
    expect(reply.skeleton?.saved_from_recent_messages).toEqual(expect.arrayContaining([expect.objectContaining({ as: "idea note", text: SAID })]));
  });
});
