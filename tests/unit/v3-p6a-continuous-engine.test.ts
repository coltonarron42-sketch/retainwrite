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
  grokChatJson: async (args: { model: string; system: string; user: string; jsonSchema?: { name: string } }) => {
    grokCalls.push({ model: args.model, system: args.system, user: args.user });
    // The bookkeeping call reads the same queued turn without using it up; Pau's reply call takes it.
    if (args.jsonSchema?.name === "continuous_capture") return lastTurn ?? grokQueue[0] ?? { ok: true, model: args.model, text: JSON.stringify({}) };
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

describe("Phase 6a (1): per-note idea and direction tone", () => {
  it("persists per-note tone in shared-document, renders mixed tones in one open section, wakes yellow dot on settle, and preserves tone on edit/undo", () => {
    const base = seedSampleDoc();
    const withNotes = applyDocumentPatch({
      current: base,
      revisions: [],
      baseVersion: base.version,
      actor: "pau",
      ops: [
        {
          type: "set_section_notes",
          sectionId: "body1",
          notes: [
            { id: "n1", text: "Weekly one-on-ones built trust.", tone: "direction" } as never,
            { id: "n2", text: "Maybe mention scheduling flexibility too.", tone: "idea" } as never,
          ],
        },
      ],
    });
    expect(withNotes.ok).toBe(true);
    if (!withNotes.ok) return;

    const roundTripped = parseSharedDocument(JSON.stringify(withNotes.document));
    expect(roundTripped).not.toBeNull();
    const bodySec = roundTripped!.sections.filter((s) => s.id === "body1")[0]!;
    expect((bodySec.notes[0] as { tone?: string }).tone).toBe("direction");
    expect((bodySec.notes[1] as { tone?: string }).tone).toBe("idea");

    // Mixed tones inside a single status="open" section
    const viewSections = buildWorkspaceSections({ sharedDoc: roundTripped });
    const bodyView = viewSections.filter((s) => s.id === "body1")[0]!;
    expect(bodyView.notes.map((n) => n.tone)).toEqual(["direction", "idea"]);

    // Settling n2 from idea -> direction changes skeletonContentSignature and wakes yellow dot
    const beforeSig = skeletonContentSignature(roundTripped);
    const settled = applyDocumentPatch({
      current: roundTripped!,
      revisions: withNotes.revisions,
      baseVersion: roundTripped!.version,
      actor: "pau",
      ops: [
        {
          type: "set_section_notes",
          sectionId: "body1",
          notes: [
            { id: "n1", text: "Weekly one-on-ones built trust.", tone: "direction" } as never,
            { id: "n2", text: "Maybe mention scheduling flexibility too.", tone: "direction" } as never,
          ],
        },
      ],
    });
    expect(settled.ok).toBe(true);
    if (!settled.ok) return;
    const afterSig = skeletonContentSignature(settled.document);
    expect(afterSig).not.toBe(beforeSig);
    expect(
      resolveControlVisualState({
        hasOutline: true,
        isOpen: false,
        currentSignature: afterSig,
        lastSeenSignature: beforeSig,
        lastUpdatedBy: "pau",
      }),
    ).toBe("new");

    // Inline edit and delete-section undo both preserve tone
    const edited = editNoteInSection(
      settled.document.sections.filter((s) => s.id === "body1")[0]!.notes,
      "n1",
      "Weekly one-on-ones built lasting team trust.",
    );
    expect((edited[0] as { tone?: string }).tone).toBe("direction");
    const undoOps = buildDeleteSectionUndoOps(
      settled.document.sections.filter((s) => s.id === "body1")[0]!,
      1,
    );
    const notesOp = undoOps.filter((op) => op.type === "set_section_notes")[0];
    expect(notesOp && notesOp.type === "set_section_notes" ? (notesOp.notes[0] as { tone?: string }).tone : null).toBe(
      "direction",
    );
  });

  it("PATCH /document accepts and persists per-note tone", async () => {
    const { PATCH } = await import("@/app/api/papers/[paperId]/document/route");
    const { doc } = readFakeDoc(PAPER_ID);
    const res = await PATCH(
      new Request(`http://localhost/api/papers/${PAPER_ID}/document`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseVersion: doc.version,
          actor: "student",
          ops: [
            {
              type: "set_section_notes",
              sectionId: "body1",
              notes: [{ id: "n_dir", text: "Mandy led by coaching.", tone: "direction" }],
            },
          ],
        }),
      }),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; document: SharedPaperDocument };
    expect(json.ok).toBe(true);
    const saved = json.document.sections.filter((s) => s.id === "body1")[0]!;
    expect((saved.notes[0] as { tone?: string }).tone).toBe("direction");
  });
});

describe("Phase 6a (2): B3 structured assignment correction extraction", () => {
  it("extracts length, due date, and citation style via deterministic regex with zero model calls and leaves untouched fields intact", async () => {
    const mod = await import("@/lib/assignment/chat-correction");
    const extracted = mod.extractAssignmentCorrections({
      message: "Actually it's 1,500 words, due Friday Dec 18, and MLA 9.",
      now: new Date("2026-12-13T12:00:00.000Z"),
    });
    expect(extracted.correctedFields).toEqual(expect.arrayContaining(["length", "dueDate", "citationStyle"]));
    expect(extracted.lengthValue?.wordsMin).toBe(1500);
    expect(extracted.coercedDueDate).toBe("2026-12-18");
    expect(extracted.patch.citationStyle).toBe("MLA 9");

    const { nextRequirements, changedFields } = mod.applyCorrectionsToRequirements(
      fakeDb.assignments[0]!.requirements,
      extracted,
    );
    expect(changedFields).toEqual(expect.arrayContaining(["length", "dueDate", "citationStyle"]));
    expect((nextRequirements.length as { source: string }).source).toBe("student_edited");
    expect((nextRequirements.dueDate as { source: string; value: string }).source).toBe("student_edited");
    expect((nextRequirements.dueDate as { value: string }).value).toBe("2026-12-18");
    expect((nextRequirements.citationStyle as { source: string; value: string }).value).toBe("MLA 9");
    expect((nextRequirements.topic as { value: string }).value).toBe("Servant leadership during change");

    const meta = mod.buildPaperMetaPatchFromCorrections(extracted);
    expect(meta.required_length).toContain("1,500");
    expect(meta.due_date).toBe("2026-12-18");
    expect(meta.citation_style).toBe("MLA 9");
  });

  it("returns no corrections for an ordinary paper sentence", async () => {
    const mod = await import("@/lib/assignment/chat-correction");
    const extracted = mod.extractAssignmentCorrections({
      message: "Greenleaf wrote in 1970 that servant leaders prioritize employee growth first.",
    });
    expect(extracted.correctedFields).toEqual([]);
  });
});

describe("Phase 6a (3-6): verbatim lock, direction judgment, progressive retirement, early paragraphs, and title refinement", () => {
  it("accepts verbatim student prose and rejects AI-rewritten or invented sentences", async () => {
    const mod = await import("@/lib/coach/continuous-turn");
    const studentMsg =
      "Here is my intro draft: Mandy changed our store culture by holding weekly one-on-ones with every associate.";
    expect(
      mod.extractVerifiedStudentSentence(
        studentMsg,
        "Mandy changed our store culture by holding weekly one-on-ones with every associate.",
      ),
    ).toBe("Mandy changed our store culture by holding weekly one-on-ones with every associate.");

    // AI polished "changed our store culture" -> "transformed our retail environment" MUST be rejected
    expect(
      mod.extractVerifiedStudentSentence(
        studentMsg,
        "Mandy transformed our retail environment by holding weekly one-on-ones with every associate.",
      ),
    ).toBeNull();
  });

  it("handles tweak vs new_direction (retiring old direction into retrievable memory) and progressive 2-of-4 note retirement", async () => {
    const mod = await import("@/lib/coach/continuous-turn");
    const base = seedSampleDoc();
    const withFour = applyDocumentPatch({
      current: base,
      revisions: [],
      baseVersion: base.version,
      actor: "pau",
      ops: [
        {
          type: "set_section_notes",
          sectionId: "body1",
          notes: [
            { id: "n1", text: "Mandy held weekly one-on-ones.", tone: "direction" } as never,
            { id: "n2", text: "She approved time off fairly.", tone: "direction" } as never,
            { id: "n3", text: "She mapped out promotion steps.", tone: "direction" } as never,
            { id: "n4", text: "Team hit highest quarterly retention.", tone: "direction" } as never,
          ],
        },
      ],
    });
    if (!withFour.ok) throw new Error("seed failed");

    // Cover 2 of 4 notes with verbatim sentences
    const studentProse =
      "Mandy held weekly one-on-ones with every associate on the floor. She also approved time off fairly so the crew felt respected.";
    const partialPlan = mod.planContinuousDocumentOps({
      doc: withFour.document,
      studentMessage: studentProse,
      payload: mod.parseContinuousTurnOutput({
        paras: ["Those two sentences cover your first two points nicely. Ready to bring in the promotion steps next?"],
        directionChange: "none",
        paragraphIntent: "paper_sentence",
        targetSectionId: "body1",
        studentTextToPlace: studentProse,
        noteUpdates: [
          { action: "retire_note", sectionId: "body1", noteId: "n1", text: "" },
          { action: "retire_note", sectionId: "body1", noteId: "n2", text: "" },
        ],
        refinedTitle: "",
        titleRequestedByStudent: false,
        assignmentPatch: { requiredLength: "", dueDate: "", citationStyle: "", course: "", formattingRules: [] },
        readyForFlowCheck: false,
      }),
    });
    expect(partialPlan.studentOps.length).toBeGreaterThanOrEqual(2);
    expect(partialPlan.retiredNoteIds).toEqual(["n1", "n2"]);

    const afterStudent = applyDocumentPatch({
      current: withFour.document,
      revisions: withFour.revisions,
      baseVersion: withFour.document.version,
      actor: "student",
      ops: partialPlan.studentOps,
    });
    expect(afterStudent.ok).toBe(true);
    if (!afterStudent.ok) return;
    const afterPau = applyDocumentPatch({
      current: afterStudent.document,
      revisions: afterStudent.revisions,
      baseVersion: afterStudent.document.version,
      actor: "pau",
      ops: partialPlan.pauOps,
    });
    expect(afterPau.ok).toBe(true);
    if (!afterPau.ok) return;

    const visibleNotes = buildWorkspaceSections({ sharedDoc: afterPau.document }).filter((s) => s.id === "body1")[0]!
      .notes;
    expect(visibleNotes.map((n) => n.id)).toEqual(["n3", "n4"]);

    // New direction sets old direction aside silently and stays retrievable in paper memory
    const shiftPlan = mod.planContinuousDocumentOps({
      doc: afterPau.document,
      studentMessage: "Actually I want to switch this section to transformational leadership under Satya Nadella.",
      payload: mod.parseContinuousTurnOutput({
        paras: ["Switching to Satya Nadella works well here. What specific change he led stands out to you?"],
        directionChange: "new_direction",
        paragraphIntent: "none",
        targetSectionId: "body1",
        studentTextToPlace: "",
        noteUpdates: [
          {
            action: "replace_direction",
            sectionId: "body1",
            noteId: "",
            text: "Transformational leadership through Satya Nadella's culture shift at Microsoft.",
          },
        ],
        refinedTitle: "Transformational Leadership at Microsoft",
        titleRequestedByStudent: false,
        assignmentPatch: { requiredLength: "", dueDate: "", citationStyle: "", course: "", formattingRules: [] },
        readyForFlowCheck: false,
      }),
    });
    const afterShift = applyDocumentPatch({
      current: afterPau.document,
      revisions: afterPau.revisions,
      baseVersion: afterPau.document.version,
      actor: "pau",
      ops: shiftPlan.pauOps,
    });
    expect(afterShift.ok).toBe(true);
    if (!afterShift.ok) return;
    const shiftedBody = afterShift.document.sections.filter((s) => s.id === "body1")[0]!;
    const activeAfterShift = shiftedBody.notes.filter((n) => !n.addressed);
    expect(activeAfterShift).toHaveLength(1);
    expect(activeAfterShift[0]!.text).toContain("Satya Nadella");

    // Old retired promotion note is still retrievable via retrieveRelevantMemory
    const snap = buildPaperMemorySnapshot({
      paperId: PAPER_ID,
      paper: { title: afterShift.document.title },
      assignment: null,
      autosaveRows: [],
      sharedDoc: afterShift.document,
      revisions: afterShift.revisions,
    });
    const recalled = retrieveRelevantMemory(snap, { query: "what was my earlier promotion steps note?" });
    expect(recalled.retrievedIdeas.some((idea) => idea.text.includes("promotion steps") && idea.retired)).toBe(true);
  });

  it("handles early-paragraph intent (brainstorm_note vs paper_sentence vs clarify) and title protection rules", async () => {
    const mod = await import("@/lib/coach/continuous-turn");
    const doc = seedSampleDoc();

    // clarify -> zero ops
    const clarifyPlan = mod.planContinuousDocumentOps({
      doc,
      studentMessage: "Maybe retail teams fall apart when managers lean on strict policy instead of listening.",
      payload: mod.parseContinuousTurnOutput({
        paras: ["Do you want to keep that as a rough idea note for now, or place it straight into your introduction?"],
        directionChange: "none",
        paragraphIntent: "clarify",
        targetSectionId: "intro",
        studentTextToPlace: "",
        noteUpdates: [],
        refinedTitle: "",
        titleRequestedByStudent: false,
        assignmentPatch: { requiredLength: "", dueDate: "", citationStyle: "", course: "", formattingRules: [] },
        readyForFlowCheck: false,
      }),
    });
    expect(clarifyPlan.studentOps).toEqual([]);
    expect(clarifyPlan.pauOps).toEqual([]);

    // brainstorm_note -> saved as idea note
    const brainstormPlan = mod.planContinuousDocumentOps({
      doc,
      studentMessage: "Rough thought: turnover spikes when schedules keep changing at the last minute.",
      payload: mod.parseContinuousTurnOutput({
        paras: ["Good angle to keep handy. Want to tie that to your first body section?"],
        directionChange: "none",
        paragraphIntent: "brainstorm_note",
        targetSectionId: "body1",
        studentTextToPlace: "",
        noteUpdates: [],
        refinedTitle: "",
        titleRequestedByStudent: false,
        assignmentPatch: { requiredLength: "", dueDate: "", citationStyle: "", course: "", formattingRules: [] },
        readyForFlowCheck: false,
      }),
    });
    expect(brainstormPlan.studentOps).toEqual([]);
    expect(brainstormPlan.pauOps).toHaveLength(1);
    const noteOp = brainstormPlan.pauOps[0]!;
    expect(noteOp.type).toBe("set_section_notes");
    if (noteOp.type === "set_section_notes") {
      expect((noteOp.notes[0] as { tone?: string }).tone).toBe("idea");
    }

    // Required title on assignment sheet is NEVER overwritten
    const reqTitlePlan = mod.planContinuousDocumentOps({
      doc,
      studentMessage: "Let's focus on servant leadership.",
      assignmentRawText: 'Required title: Leading Through Change in Modern Organizations',
      payload: mod.parseContinuousTurnOutput({
        paras: ["Got it."],
        directionChange: "none",
        paragraphIntent: "none",
        targetSectionId: "intro",
        studentTextToPlace: "",
        noteUpdates: [],
        refinedTitle: "Servant Leadership in Retail",
        titleRequestedByStudent: false,
        assignmentPatch: { requiredLength: "", dueDate: "", citationStyle: "", course: "", formattingRules: [] },
        readyForFlowCheck: false,
      }),
    });
    expect(reqTitlePlan.pauOps.filter((o) => o.type === "set_title")).toEqual([]);
    expect(reqTitlePlan.studentOps.filter((o) => o.type === "set_title")).toEqual([]);

    // Student-edited title is NEVER overwritten unless student asks in chat
    const studentEditedDoc: SharedPaperDocument = { ...doc, title: "My Custom Title", titleUpdatedBy: "student" };
    const blockedTitle = mod.planContinuousDocumentOps({
      doc: studentEditedDoc,
      studentMessage: "Let's talk about weekly check-ins.",
      payload: mod.parseContinuousTurnOutput({
        paras: ["Sure."],
        directionChange: "none",
        paragraphIntent: "none",
        targetSectionId: "body1",
        studentTextToPlace: "",
        noteUpdates: [],
        refinedTitle: "Weekly Check-Ins and Trust",
        titleRequestedByStudent: false,
        assignmentPatch: { requiredLength: "", dueDate: "", citationStyle: "", course: "", formattingRules: [] },
        readyForFlowCheck: false,
      }),
    });
    expect(blockedTitle.pauOps.filter((o) => o.type === "set_title")).toEqual([]);
    expect(blockedTitle.studentOps.filter((o) => o.type === "set_title")).toEqual([]);

    const requestedTitle = mod.planContinuousDocumentOps({
      doc: studentEditedDoc,
      studentMessage: "Change my title to Leading With Trust in Retail.",
      payload: mod.parseContinuousTurnOutput({
        paras: ["Updated your title to Leading With Trust in Retail — you can tweak it anytime."],
        directionChange: "none",
        paragraphIntent: "none",
        targetSectionId: "body1",
        studentTextToPlace: "",
        noteUpdates: [],
        refinedTitle: "Leading With Trust in Retail",
        titleRequestedByStudent: true,
        assignmentPatch: { requiredLength: "", dueDate: "", citationStyle: "", course: "", formattingRules: [] },
        readyForFlowCheck: false,
      }),
    });
    expect(requestedTitle.studentOps.filter((o) => o.type === "set_title")).toEqual([
      { type: "set_title", title: "Leading With Trust in Retail" },
    ]);
  });
});

describe("Phase 6a (7): real POST /coach/answer continuous mode on fake Supabase", () => {
  it("runs 1 MODEL_FAST call, sees silent Skeleton edits, places verbatim sentence, retires covered note, and applies B3 corrections", async () => {
    const doc = seedSampleDoc();
    const withSilentEdit = applyDocumentPatch({
      current: doc,
      revisions: [],
      baseVersion: doc.version,
      actor: "student",
      ops: [
        {
          type: "set_section_notes",
          sectionId: "body1",
          notes: [
            { id: "n_trust", text: "Weekly one-on-ones built trust.", tone: "direction" } as never,
            { id: "n_promo", text: "Clear promotion paths kept associates motivated.", tone: "direction" } as never,
          ],
        },
        {
          type: "insert_sentence",
          sectionId: "intro",
          insertAt: 0,
          text: "Retail turnover often starts when managers ignore daily floor stress.",
        },
      ],
    });
    if (!withSilentEdit.ok) throw new Error("seed failed");
    resetFakeDb(withSilentEdit.document);

    const studentMsg =
      "Actually it's 1,500 words and MLA 9. Here is my body line: Mandy built lasting trust by holding weekly one-on-ones with every associate.";
    grokQueue.push({
      ok: true,
      model: "grok-4-1-fast-reasoning",
      text: JSON.stringify({
        paras: [
          "Got it — I updated your paper target to 1,500 words in MLA 9.",
          "I placed your sentence into Body 1 and cleared your trust note. Want to write the next line about promotion paths?",
        ],
        directionChange: "none",
        paragraphIntent: "paper_sentence",
        targetSectionId: "body1",
        studentTextToPlace: "Mandy built lasting trust by holding weekly one-on-ones with every associate.",
        noteUpdates: [{ action: "retire_note", sectionId: "body1", noteId: "n_trust", text: "" }],
        refinedTitle: "Servant Leadership on the Retail Floor",
        titleRequestedByStudent: false,
        assignmentPatch: {
          requiredLength: "1,500 words",
          dueDate: "",
          citationStyle: "MLA 9",
          course: "",
          formattingRules: [],
        },
        readyForFlowCheck: false,
      }),
    });

    const { POST } = await import("@/app/api/papers/[paperId]/coach/answer/route");
    const res = await POST(
      new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "answer",
          stage: 2,
          section: "body1",
          message: studentMsg,
          continuous: true,
        }),
      }),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      paras: string[];
      docUpdated?: boolean;
      updatedTitle?: string | null;
      correctedFields?: string[];
      readyForFlowCheck?: boolean;
    };

    // Two MODEL_FAST calls in parallel: Pau's reply and the bookkeeping for the Skeleton
    expect(grokCalls).toHaveLength(2);
    // Silent student Skeleton edit visible in prompt payload
    expect(grokCalls[0]!.user).toContain("Retail turnover often starts when managers ignore daily floor stress.");
    expect(grokCalls[0]!.user).toContain("n_trust");

    expect(json.docUpdated).toBe(true);
    expect(json.updatedTitle).toBe("Servant Leadership on the Retail Floor");
    expect(json.correctedFields).toEqual(expect.arrayContaining(["length", "citationStyle"]));
    expect(json.readyForFlowCheck).toBe(false);

    // Verify Skeleton state persisted in fakeDb
    const { doc: updated } = readFakeDoc(PAPER_ID);
    const bodySec = updated.sections.filter((s) => s.id === "body1")[0]!;
    expect(bodySec.sentences.map((s) => s.text)).toContain(
      "Mandy built lasting trust by holding weekly one-on-ones with every associate.",
    );
    expect(bodySec.notes.filter((n) => !n.addressed).map((n) => n.id)).toEqual(["n_promo"]);
    expect(updated.title).toBe("Servant Leadership on the Retail Floor");

    // Verify B3 corrections persisted to assignments and papers
    expect(fakeDb.papers[0]!.required_length).toContain("1,500");
    expect(fakeDb.papers[0]!.citation_style).toBe("MLA 9");
    const savedReqs = fakeDb.assignments[0]!.requirements as Record<string, { source: string; value: unknown }>;
    expect(savedReqs.citationStyle!.source).toBe("student_edited");
    expect(savedReqs.citationStyle!.value).toBe("MLA 9");
  });

  it("silently yields to concurrent student_won title edit while applying non-conflicting Pau note ops", async () => {
    concurrentStudentTitleOnNextPauPatch = "Student's Own Title";
    grokQueue.push({
      ok: true,
      model: "grok-4-1-fast-reasoning",
      text: JSON.stringify({
        paras: ["Nice angle on team check-ins. What happened after those meetings?"],
        directionChange: "none",
        paragraphIntent: "none",
        targetSectionId: "body1",
        studentTextToPlace: "",
        noteUpdates: [
          { action: "add_idea", sectionId: "body1", noteId: "", text: "Weekly check-ins lowered stress." },
        ],
        refinedTitle: "Pau Proposed Title",
        titleRequestedByStudent: false,
        assignmentPatch: { requiredLength: "", dueDate: "", citationStyle: "", course: "", formattingRules: [] },
        readyForFlowCheck: false,
      }),
    });

    const { POST } = await import("@/app/api/papers/[paperId]/coach/answer/route");
    const res = await POST(
      new Request(`http://localhost/api/papers/${PAPER_ID}/coach/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "answer",
          stage: 2,
          section: "body1",
          message: "Weekly check-ins lowered stress across the team.",
          continuous: true,
        }),
      }),
      { params: Promise.resolve({ paperId: PAPER_ID }) },
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as { paras: string[]; docUpdated?: boolean; updatedTitle?: string | null };
    expect(json.paras.length).toBeGreaterThan(0);
    expect(json.docUpdated).toBe(true);
    expect(json.updatedTitle).toBeNull();

    const { doc: updated } = readFakeDoc(PAPER_ID);
    expect(updated.title).toBe("Student's Own Title");
    const bodySec = updated.sections.filter((s) => s.id === "body1")[0]!;
    expect(bodySec.notes.some((n) => n.text.includes("Weekly check-ins lowered stress."))).toBe(true);
  });

  it("exposes activeNoteItems with id and tone on PaperMemorySnapshot", () => {
    const base = seedSampleDoc();
    const withNotes = applyDocumentPatch({
      current: base,
      revisions: [],
      baseVersion: base.version,
      actor: "pau",
      ops: [
        {
          type: "set_section_notes",
          sectionId: "body1",
          notes: [{ id: "note_a", text: "Servant leadership in retail", tone: "direction" } as never],
        },
      ],
    });
    if (!withNotes.ok) throw new Error("seed failed");
    const snap = buildPaperMemorySnapshot({
      paperId: PAPER_ID,
      paper: { title: "Retail Teams" },
      assignment: null,
      autosaveRows: [],
      sharedDoc: withNotes.document,
    });
    const body = snap.document.sections.filter((s) => s.id === "body1")[0] as unknown as {
      activeNoteItems?: { id: string; text: string; tone: string }[];
    };
    expect(body.activeNoteItems).toEqual([
      { id: "note_a", text: "Servant leadership in retail", tone: "direction" },
    ]);
  });
});

describe("Phase 6a (8): v3 prompt copy cleanup", () => {
  it("removes Begin coaching, section roadmap, and lock scripts while keeping core coaching invariants", () => {
    expect(PAU_GOAL).not.toMatch(/Begin coaching/i);
    expect(PAU_GOAL).not.toMatch(/section roadmap/i);
    expect(PAU_GOAL).not.toMatch(/lock the idea/i);
    expect(PAU_CORE_PROMPT).toMatch(/Keep the student focused on their paper/);
    expect(PAU_CORE_PROMPT).toMatch(/Teach, then ask/);
    expect(PAU_CORE_PROMPT).toMatch(/Never write their sentences/);

    const stageCopy = `${STAGE_PURPOSE[1]} ${STAGE_PURPOSE[2]} ${STAGE_PURPOSE[3]}`;
    expect(stageCopy).not.toMatch(/Begin coaching/i);
    expect(stageCopy).not.toMatch(/section roadmap/i);
    expect(stageCopy).not.toMatch(/confirm, and lock/i);
  });
});
