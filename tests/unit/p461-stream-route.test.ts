import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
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
import {
  buildWorkspaceSections,
  resolveControlVisualState,
  skeletonContentSignature,
} from "@/lib/skeleton/floating-state";
import { buildDeleteSectionUndoOps, editNoteInSection } from "@/lib/skeleton/section-actions";
import { buildPaperMemorySnapshot, retrieveRelevantMemory } from "@/lib/memory/paper-memory";
import { PAU_CORE_PROMPT, PAU_GOAL } from "@/lib/coach/pau-prompt";
import { PAPER_CONTEXT_FIELD, STAGE_PURPOSE } from "@/lib/stage1/paper-context";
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
let grokCalls: { model: string; system: string; user: string }[] = [];
// The bookkeeping call runs after Pau's reply and reads the same queued turn the reply took.
let lastTurn: { ok: boolean; model?: string; text?: string; reason?: string } | null = null;
// Streaming script: each reply attempt writes its chunks through onDelta, then succeeds or fails.
let streamScript: { chunks: string[]; fail?: boolean }[] = [];
let captureText: string | null = null;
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
  grokChatText: async (args: { model: string; system: string; user: string }) => {
    grokCalls.push({ model: args.model, system: args.system, user: args.user });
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
  grokChatTextStream: async (args: { model: string; system: string; user: string; onDelta: (t: string) => void }) => {
    grokCalls.push({ model: args.model, system: args.system, user: args.user });
    const step = streamScript.shift() ?? { chunks: [] };
    for (const c of step.chunks) args.onDelta(c);
    if (step.fail) return { ok: false, reason: "stream_failed" };
    return { ok: true, model: args.model, text: step.chunks.join("").trim() };
  },
  grokChatJson: async (args: { model: string; system: string; user: string; jsonSchema?: { name: string } }) => {
    grokCalls.push({ model: args.model, system: args.system, user: args.user });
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

// P2 #456: "The introduction is done." on an idea-only intro. Pau's own reply must reach the student
// unchanged, and her input must carry the intro's real state ("has an idea, no sentences yet").

const INTRO_NOTE = "For my intro I want to say phones distract students and make it harder to focus in class.";
const sec = (id: string, title: string, role: string, order: number, notes: string[] = []) => ({
  id, title, role, order, status: "open", prose: "", sentences: [],
  notes: notes.map((text, i) => ({ id: `${id}_n${i}`, text, addressed: false, tone: "idea", updatedAt: "", updatedBy: "pau" })),
  sectionVersion: 1, lastStudentEditAt: null, updatedAt: "", updatedBy: "pau",
});
const ideaOnlyDoc = () =>
  ({
    ...createEmptySharedDocument(PAPER_ID, { title: "Cell Phones in Classrooms", actor: "pau" }),
    sections: [sec("intro", "intro with a thesis", "intro", 0, [INTRO_NOTE]), sec("body", "two or three body paragraphs", "body", 1), sec("conclusion", "conclusion", "conclusion", 2)],
  }) as unknown as SharedPaperDocument;

const SENTENCE = "A four-day school week could give students more time to rest and recharge.";
const sentenceCapture = JSON.stringify({ paragraphIntent: "paper_sentence", targetSectionId: "intro", studentTextToPlace: SENTENCE });

type Ev = { type: string; text?: string; paras?: string[]; docUpdated?: boolean; document?: SharedPaperDocument };
const postStream = async (message: string): Promise<Ev[]> => {
  const { POST } = await import("@/app/api/papers/[paperId]/coach/answer/route");
  const res = await POST(
    new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "answer", stage: 2, section: "intro", message, continuous: true, stream: true }),
    }),
    { params: Promise.resolve({ paperId: PAPER_ID }) },
  );
  expect(res.status).toBe(200);
  const text = await res.text();
  return text.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Ev);
};
const done = (evs: Ev[]) => evs.filter((e) => e.type === "done")[0]!;
const typesOf = (evs: Ev[]) => evs.map((e) => e.type);

describe("streaming turn on the real route", () => {
  beforeEach(() => resetFakeDb(ideaOnlyDoc()));

  it("sends Pau's words as deltas first, then her final reply, then the done answer, all matching", async () => {
    streamScript.push({ chunks: ["That's a real ", "point.\n\n", "What does it look like in class?"] });
    captureText = JSON.stringify({ paragraphIntent: "none" });
    const evs = await postStream("Phones distract me.");
    const order = typesOf(evs).filter((k) => k !== "status" && k !== "tick" && k !== "document");
    expect(order).toEqual(["delta", "delta", "delta", "reply", "done"]);
    const streamed = evs.filter((e) => e.type === "delta").map((e) => e.text).join("");
    const reply = evs.filter((e) => e.type === "reply")[0]!;
    expect(reply.paras).toEqual(["That's a real point.", "What does it look like in class?"]);
    expect(streamed.split(/\n{2,}/).map((x) => x.trim())).toEqual(reply.paras);
    expect(done(evs).paras).toEqual(reply.paras);
  });

  it("saves the same reply it streamed, so a reload shows what the student read", async () => {
    streamScript.push({ chunks: ["Good start on the intro."] });
    captureText = JSON.stringify({ paragraphIntent: "none" });
    await postStream("Phones distract me.");
    const row = fakeDb.paper_autosaves.filter((r) => r.field_key === "conversation_memory")[0];
    expect(JSON.stringify(row?.value ?? row)).toContain("Good start on the intro.");
  });

  it("#460: a complete sentence in the student's words is placed as their sentence when Pau calls it a line for the intro", async () => {
    streamScript.push({ chunks: ["That's another good line for the intro. What should come next?"] });
    captureText = sentenceCapture;
    const evs = await postStream(SENTENCE);
    const d = done(evs);
    expect(d.docUpdated).toBe(true);
    const intro = d.document!.sections.filter((x) => x.id === "intro")[0]!;
    expect(intro.sentences.map((x) => x.text)).toContain(SENTENCE);
    expect(intro.notes.filter((n) => n.text === SENTENCE)).toHaveLength(0);
  });

  it("#460: the bookkeeping call is given Pau's reply and the same conversation she read", async () => {
    streamScript.push({ chunks: ["That's another good line for the intro."] });
    captureText = sentenceCapture;
    await postStream(SENTENCE);
    const reply = grokCalls.map((c) => JSON.parse(c.user) as Record<string, unknown>).filter((u) => "paper_context" in u)[0]!;
    const cap = grokCalls.map((c) => JSON.parse(c.user) as Record<string, unknown>).filter((u) => "pau_reply" in u)[0]!;
    expect(cap.pau_reply).toEqual(["That's another good line for the intro."]);
    expect(cap.conversation).toEqual(reply.conversation);
    expect(cap.progress).toEqual(reply.progress);
  });

  it("a stream that breaks partway resets the words and tries once more; the final reply is the second one", async () => {
    streamScript.push({ chunks: ["Half a sent"], fail: true }, { chunks: ["Here is the whole reply."] });
    captureText = JSON.stringify({ paragraphIntent: "none" });
    const evs = await postStream("Phones distract me.");
    const order = typesOf(evs).filter((k) => k !== "status" && k !== "tick" && k !== "document");
    expect(order).toEqual(["delta", "reset", "delta", "reply", "done"]);
    expect(done(evs).paras).toEqual(["Here is the whole reply."]);
  });

  it("a stream that breaks twice ends in the honest error, never in the half reply", async () => {
    streamScript.push({ chunks: ["Half a sent"], fail: true }, { chunks: ["Another ha"], fail: true });
    captureText = JSON.stringify({ paragraphIntent: "none" });
    const evs = await postStream("Phones distract me.");
    const d = done(evs);
    expect(d.paras?.join(" ")).toMatch(/couldn't|try again/i);
    expect(d.paras?.join(" ")).not.toMatch(/Half a sent|Another ha/);
    expect(evs.filter((e) => e.type === "reply")[0]?.paras).toEqual(d.paras);
  });

  it("does not stream words on a write request, where a paste check could pull them back", async () => {
    grokQueue.push({ ok: true, model: "grok-4-1-fast-reasoning", text: JSON.stringify({ paras: ["I can't write it for you. What do you want to say first?"] }) });
    const evs = await postStream("Write my introduction for me.");
    expect(typesOf(evs)).not.toContain("delta");
    expect(done(evs).paras?.length).toBeGreaterThan(0);
  });
});
