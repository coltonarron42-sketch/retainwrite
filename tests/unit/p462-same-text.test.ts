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
import { parseConversationMemory, mergeConversationTurns } from "@/lib/memory/paper-memory";
import { pauParasFromText } from "@/lib/coach/pau-text";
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
const NOTE = "kids are tired by Friday";
const noteDoc = () =>
  ({
    ...createEmptySharedDocument(PAPER_ID, { title: "Four-day school week", actor: "pau" }),
    sections: [sec("intro", "intro with a thesis", "intro", 0, [NOTE]), sec("body", "two or three body paragraphs", "body", 1), sec("conclusion", "conclusion", "conclusion", 2)],
  }) as unknown as SharedPaperDocument;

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
  return (await res.text()).split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Ev);
};
const only = (evs: Ev[], type: string) => evs.filter((e) => e.type === type);
const streamedParas = (evs: Ev[]) => {
  // The chat shows what streamed after the last reset.
  let text = "";
  for (const e of evs) {
    if (e.type === "reset") text = "";
    if (e.type === "delta") text += e.text ?? "";
  }
  return pauParasFromText(text);
};
const savedPauText = () => {
  const row = fakeDb.paper_autosaves.filter((r) => r.field_key === "conversation_memory")[0];
  const store = parseConversationMemory(String(row?.draft_text ?? ""));
  return store.turns.filter((t) => t.who === "pau").at(-1)?.text ?? "";
};

// The sentence QA lost mid-stream (#462): it names the student's note, and the old cleanup dropped any
// sentence that "spoke for the student's note".
const REPLY = [
  "Nice, that connects to what you said about Friday.",
  `Your note "${NOTE}" is one piece of evidence. Can you turn that into a full sentence of your own? Here's a sentence shape to aim for: a claim, then the reason.`,
].join("\n\n");

describe("#462: what Pau streamed is what stays", () => {
  beforeEach(() => resetFakeDb(noteDoc()));

  it("keeps every sentence she wrote: the streamed text, the reply event, the done answer and the saved turn are the same", async () => {
    streamScript.push({ chunks: [REPLY.slice(0, 60), REPLY.slice(60)] });
    captureText = JSON.stringify({ paragraphIntent: "none" });
    const evs = await postStream("kids are tired by Friday so I think the week should be shorter.");
    const want = pauParasFromText(REPLY);
    expect(want.join(" ")).toContain(`Your note "${NOTE}" is one piece of evidence.`);
    expect(streamedParas(evs)).toEqual(want);
    expect(only(evs, "reply")[0]!.paras).toEqual(want);
    expect(only(evs, "done")[0]!.paras).toEqual(want);
    expect(savedPauText()).toBe(want.join("\n\n"));
  });

  it("does not shorten a long paragraph or drop paragraphs past the eighth", async () => {
    const long = `${"A thoughtful sentence about the schedule. ".repeat(30)}Done.`;
    const many = Array.from({ length: 10 }, (_, i) => `Paragraph number ${i + 1} stays.`);
    streamScript.push({ chunks: [[long, ...many].join("\n\n")] });
    captureText = JSON.stringify({ paragraphIntent: "none" });
    const evs = await postStream("What should I do next?");
    const paras = only(evs, "done")[0]!.paras!;
    expect(paras).toHaveLength(11);
    expect(paras[0]!.length).toBeGreaterThan(900);
    expect(streamedParas(evs)).toEqual(paras);
  });

  it("leaves her opening praise alone", async () => {
    streamScript.push({ chunks: ["Nice. Phones are a real distraction. What happens when one buzzes in class?"] });
    captureText = JSON.stringify({ paragraphIntent: "none" });
    const evs = await postStream("Phones buzz all day.");
    expect(only(evs, "done")[0]!.paras![0]).toBe("Nice. Phones are a real distraction. What happens when one buzzes in class?");
  });

  it("when a review redoes her reply, the chat is reset and the second reply is the one saved", async () => {
    streamScript.push({ chunks: ["Your paper will argue that phones should be banned. Is that right?"] }, { chunks: ["What do you think phones do to class time?"] });
    captureText = JSON.stringify({ paragraphIntent: "none" });
    const evs = await postStream("Phones are bad.");
    expect(only(evs, "reset")).toHaveLength(1);
    expect(streamedParas(evs)).toEqual(["What do you think phones do to class time?"]);
    expect(only(evs, "done")[0]!.paras).toEqual(["What do you think phones do to class time?"]);
    expect(savedPauText()).toBe("What do you think phones do to class time?");
  });

  it("the continuous route no longer runs her words through the sentence-dropping cleanup", () => {
    const src = readFileSync("app/api/papers/[paperId]/coach/answer/route.ts", "utf8");
    expect(src).not.toContain("cleanContParas");
    expect(readFileSync("lib/coach/continuous-run.ts", "utf8")).toContain("pauParasFromText");
  });
});

describe("#462: when final words differ from what streamed, the chat is told to show the final words", () => {
  it("resets and re-sends the final text so streamed and final match", async () => {
    const { runContinuousTurn } = await import("@/lib/coach/continuous-run");
    const sec0 = { id: "conclusion", title: "conclusion", role: "conclusion", order: 0, status: "open", prose: "", sentences: [], notes: [], sectionVersion: 1, lastStudentEditAt: null, updatedAt: "", updatedBy: "pau" };
    const empty = { v: 1, paperId: "p", version: 1, title: "t", titleUpdatedBy: "pau", sections: [sec0], updatedAt: "", updatedBy: "pau" } as unknown as SharedPaperDocument;
    const events: string[] = [];
    const call = async (a: { schema?: unknown; onDelta?: (t: string) => void }) => {
      if (a.schema) return { ok: true as const, text: "{}" };
      const t = "The conclusion is finished. Which claim comes first in the analysis?";
      a.onDelta?.(t);
      return { ok: true as const, text: t };
    };
    const out = await runContinuousTurn({
      call, replySystem: "R", captureSystem: "C", replyUser: {}, captureUser: {}, doc: empty, message: "ok", priorStudentTexts: [], effort: "none", replyMs: 1000, retryMs: 1000,
      clean: (p) => p,
      onDelta: (t) => events.push(`d:${t}`),
      onReset: () => events.push("reset"),
      onReply: (p) => events.push(`r:${p.join("|")}`),
      stats: { usedFallback: false, retried: false, modelMs: 0, calls: 0, promptChars: 0, failure: null },
    });
    expect(out.paras.join(" ")).toBe("Which claim comes first in the analysis?");
    // Last reset, then everything streamed after it, is exactly the final text.
    let after = "";
    for (const e of events) {
      if (e === "reset") after = "";
      else if (e.startsWith("d:")) after += e.slice(2);
    }
    expect(pauParasFromText(after)).toEqual(out.paras);
  });
});

describe("P3: blank-line breaks survive saving and reload", () => {
  it("parseConversationMemory keeps paragraph breaks and still tidies other whitespace", () => {
    const raw = JSON.stringify({ v: 1, updatedAt: "", turns: [{ id: "t1", who: "pau", text: "First   paragraph.\n\n\n\nSecond paragraph.\r\n\r\nThird.", channel: "typed", sectionKey: null, at: "" }] });
    expect(parseConversationMemory(raw).turns[0]!.text).toBe("First paragraph.\n\nSecond paragraph.\n\nThird.");
  });
  it("mergeConversationTurns keeps paragraph breaks", () => {
    const out = mergeConversationTurns([], [{ id: "a", who: "pau", text: "One.\n\nTwo.", channel: "typed", sectionKey: null, at: "" }]);
    expect(out[0]!.text).toBe("One.\n\nTwo.");
  });
  it("a streamed turn is saved with its blank lines and comes back as the same paragraphs", async () => {
    resetFakeDb(noteDoc());
    streamScript.push({ chunks: ["First thought here.\n\nSecond thought here."] });
    captureText = JSON.stringify({ paragraphIntent: "none" });
    await postStream("Phones buzz all day.");
    const store = parseConversationMemory(String(fakeDb.paper_autosaves.filter((r) => r.field_key === "conversation_memory")[0]?.draft_text ?? ""));
    expect(store.turns.filter((t) => t.who === "pau").at(-1)!.text).toBe("First thought here.\n\nSecond thought here.");
  });
});

describe("#463: bookkeeping never deletes or overwrites the student's notes", () => {
  beforeEach(() => resetFakeDb(noteDoc()));

  it("saving a sentence leaves the idea note in the Skeleton", async () => {
    streamScript.push({ chunks: ["That's a clear sentence for your intro."] });
    captureText = JSON.stringify({
      paragraphIntent: "paper_sentence",
      targetSectionId: "intro",
      studentTextToPlace: SENTENCE,
      noteUpdates: [{ action: "retire_note", sectionId: "intro", noteId: "intro_n0", text: "" }],
    });
    const evs = await postStream(SENTENCE);
    const intro = only(evs, "done")[0]!.document!.sections.filter((s) => s.id === "intro")[0]!;
    expect(intro.sentences.map((s) => s.text)).toContain(SENTENCE);
    const note = intro.notes.filter((n) => n.text === NOTE)[0]!;
    expect(note).toBeTruthy();
    expect(note.addressed).toBeFalsy();
  });

  it("the bookkeeping schema and instructions no longer offer retiring a note", async () => {
    const { CONTINUOUS_CAPTURE_SCHEMA, buildContinuousCaptureSystem } = await import("@/lib/coach/continuous-turn");
    expect(JSON.stringify(CONTINUOUS_CAPTURE_SCHEMA)).not.toContain("retire_note");
    expect(buildContinuousCaptureSystem()).not.toMatch(/retire_note/);
  });

  it("a new direction adds a note and does not set the old ones aside", async () => {
    const { planContinuousDocumentOps, parseContinuousTurnOutput } = await import("@/lib/coach/continuous-turn");
    const doc = noteDoc();
    const plan = planContinuousDocumentOps({
      doc,
      studentMessage: "Actually I want to argue for a five-day week with longer breaks.",
      payload: parseContinuousTurnOutput({ paras: ["ok"], directionChange: "new_direction", paragraphIntent: "none", targetSectionId: "intro", noteUpdates: [{ action: "replace_direction", sectionId: "intro", noteId: "", text: "Five-day week with longer breaks." }] }),
    });
    const set = plan.pauOps.filter((o) => o.type === "set_section_notes")[0] as { notes: { text: string; addressed: boolean }[] };
    expect(set.notes.map((n) => n.text)).toEqual([NOTE, "Five-day week with longer breaks."]);
    expect(set.notes.every((n) => !n.addressed)).toBe(true);
  });

  it("settling a direction never rewrites the text of a note the student wrote", async () => {
    const { planContinuousDocumentOps, parseContinuousTurnOutput } = await import("@/lib/coach/continuous-turn");
    const plan = planContinuousDocumentOps({
      doc: noteDoc(),
      studentMessage: "Yes, that is my direction for the intro.",
      payload: parseContinuousTurnOutput({ paras: ["ok"], directionChange: "tweak", paragraphIntent: "none", targetSectionId: "intro", noteUpdates: [{ action: "settle_direction", sectionId: "intro", noteId: "intro_n0", text: "Rewritten by the bookkeeping call." }] }),
    });
    const sets = plan.pauOps.filter((o) => o.type === "set_section_notes") as { notes: { text: string }[] }[];
    // The note keeps its own words; different text can only arrive as a new note beside it.
    const notes = sets.flatMap((s) => s.notes) as { id: string; text: string }[];
    expect(notes.filter((n) => n.id === "intro_n0").map((n) => n.text)).toEqual([NOTE]);
  });
});
