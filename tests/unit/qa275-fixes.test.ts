import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { extractAssignmentCorrections } from "@/lib/assignment/chat-correction";
import { emptyRequirements, extractedField } from "@/lib/assignment/schema";
import {
  parseContinuousTurnOutput,
  planContinuousDocumentOps,
  stripSentenceLeadInLabel,
} from "@/lib/coach/continuous-turn";
import {
  allFlagsResolved,
  dedupeFlowFlags,
  flowClosingLine,
  flowFlagsForSession,
  nextUnresolvedFlag,
  reviewItems,
} from "@/lib/flow-checks/progress";
import { buildFlowSessionView } from "@/lib/flow-checks/session-view";
import type { FlowAnalysis, FlowChecksProgress, FlowFlag, LocatedSentence } from "@/lib/flow-checks/types";
import {
  applyDocumentPatch,
  createEmptySharedDocument,
  parseSharedDocument,
  SHARED_DOCUMENT_FIELD_KEY,
  type DocumentActor,
  type SharedDocumentOp,
  type SharedPaperDocument,
} from "@/lib/papers/shared-document";
import { buildCriterionAssessment } from "@/lib/pau-grade/criterion-assessment";
import { buildInitialOutlineFromAssignment, isWholePaperLabel } from "@/lib/skeleton/intake-outline";

const PAPER_ID = "fdbf6909-a447-4fbd-a02c-43fb07562e98";
const USER_ID = "user-qa275-test";
const QA275_ASSIGNMENT_MESSAGE =
  "I have to write a 5 paragraph argumentative essay, about 800 words, on whether schools should start later in the morning.";
const EXPECTED_TITLES = ["Introduction", "Body 1", "Body 2", "Body 3", "Conclusion"];

const mockGrokChatJson = vi.fn();
const mockHasGrokKey = vi.fn(() => true);

type FakeDb = {
  papers: Record<string, Record<string, unknown>>;
  assignments: Record<string, Record<string, unknown>>;
  autosaves: Record<string, Record<string, unknown>>;
};

const fakeDb: FakeDb = {
  papers: {},
  assignments: {},
  autosaves: {},
};

function resetFakeDb() {
  fakeDb.papers = {
    [PAPER_ID]: {
      id: PAPER_ID,
      user_id: USER_ID,
      current_stage: 1,
      title: null,
      course: null,
      due_date: null,
      required_length: null,
      citation_style: null,
    },
  };
  fakeDb.assignments = {};
  fakeDb.autosaves = {};
}

function makeFakeSupabase(): SupabaseClient {
  const matchFilters = (row: Record<string, unknown>, eqs: [string, unknown][]) =>
    eqs.every(([col, val]) => row[col] === val);

  const tableRows = (table: string): Record<string, unknown>[] => {
    if (table === "papers") return Object.values(fakeDb.papers);
    if (table === "assignments") return Object.values(fakeDb.assignments);
    if (table === "paper_autosaves") return Object.values(fakeDb.autosaves);
    return [];
  };

  return {
    from: (table: string) => {
      const eqs: [string, unknown][] = [];
      let pendingUpdate: Record<string, unknown> | null = null;

      const execute = () => {
        if (pendingUpdate) {
          const rows = tableRows(table).filter((r) => matchFilters(r, eqs));
          for (const row of rows) Object.assign(row, pendingUpdate);
          return { data: rows, error: null };
        }
        return { data: tableRows(table).filter((r) => matchFilters(r, eqs)), error: null };
      };

      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          eqs.push([col, val]);
          return chain;
        },
        maybeSingle: async () => ({ data: execute().data[0] ?? null, error: null }),
        update: (patch: Record<string, unknown>) => {
          pendingUpdate = patch;
          return chain;
        },
        upsert: async (payload: Record<string, unknown> | Record<string, unknown>[]) => {
          const list = Array.isArray(payload) ? payload : [payload];
          for (const item of list) {
            if (table === "assignments") {
              const pid = String(item.paper_id);
              fakeDb.assignments[pid] = { ...(fakeDb.assignments[pid] ?? {}), ...item };
            } else if (table === "paper_autosaves") {
              const key = `${String(item.paper_id)}:${String(item.field_key)}`;
              fakeDb.autosaves[key] = { ...(fakeDb.autosaves[key] ?? {}), ...item };
            }
          }
          return { data: list, error: null };
        },
        then: (resolve: (value: { data: Record<string, unknown>[]; error: null }) => void) =>
          resolve(execute()),
      };
      return chain;
    },
  } as unknown as SupabaseClient;
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai/grok", () => ({
  MODEL_FAST: "grok-4.3",
  MODEL_STRONG: "grok-4.7",
  grokChatJson: (...args: unknown[]) => mockGrokChatJson(...args),
  hasGrokKey: () => mockHasGrokKey(),
}));
vi.mock("@/lib/server/paper-context/store", () => ({
  readPaperContext: async () => ({}),
  writePaperContext: async () => undefined,
}));
vi.mock("@/lib/server/papers/shared-document-store", () => ({
  loadSharedDocument: async (_supabase: unknown, input: { paperId: string }) => {
    const row = fakeDb.autosaves[`${input.paperId}:${SHARED_DOCUMENT_FIELD_KEY}`];
    const parsed = parseSharedDocument(typeof row?.draft_text === "string" ? row.draft_text : null);
    return { document: parsed ?? createEmptySharedDocument(input.paperId), revisions: [] };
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
    const key = `${input.paperId}:${SHARED_DOCUMENT_FIELD_KEY}`;
    const existingRow = fakeDb.autosaves[key];
    const current =
      parseSharedDocument(typeof existingRow?.draft_text === "string" ? existingRow.draft_text : null) ??
      createEmptySharedDocument(input.paperId);
    const applied = applyDocumentPatch({
      current,
      revisions: [],
      baseVersion: input.baseVersion,
      actor: input.actor,
      ops: input.ops,
    });
    if (!applied.ok) return applied;
    fakeDb.autosaves[key] = {
      paper_id: input.paperId,
      user_id: input.userId,
      field_key: SHARED_DOCUMENT_FIELD_KEY,
      draft_text: JSON.stringify(applied.document),
      submitted: true,
      updated_at: applied.document.updatedAt,
    };
    return applied;
  },
}));

function qa275ParseResponse(structuralRequirements: string[]) {
  return {
    ok: true as const,
    model: "grok-4.3",
    text: JSON.stringify({
      course: null,
      instructor: null,
      paperType: "argumentative essay",
      topic: "whether schools should start later in the morning",
      promptQuestion: "Should schools start later in the morning?",
      lengthText: "800 words",
      wordsMin: 800,
      wordsMax: 800,
      pagesMin: null,
      pagesMax: null,
      citationStyle: null,
      formattingRules: [],
      sourcesCountMin: null,
      sourceTypes: null,
      specificRequiredSources: [],
      providedReadings: [],
      structuralRequirements,
      dueDate: null,
      rubricCriteria: [],
      otherInstructions: null,
      aiPolicy: "unspecified",
      evidence: {
        topic: "whether schools should start later in the morning",
        length: "800 words",
        citationStyle: null,
        dueDate: null,
        instructor: null,
      },
    }),
  };
}

function makeFiveSectionDoc(): SharedPaperDocument {
  const now = "2026-12-15T02:19:33.879Z";
  const base = createEmptySharedDocument(PAPER_ID, {
    title: "Whether Schools Should Start Later in the Morning",
    now,
    actor: "pau",
  });
  return {
    ...base,
    version: 1,
    sections: [
      { id: "intro", title: "Introduction", role: "intro", order: 0 },
      { id: "body-1", title: "Body 1", role: "body", order: 1 },
      { id: "body-2", title: "Body 2", role: "body", order: 2 },
      { id: "body-3", title: "Body 3", role: "body", order: 3 },
      { id: "conclusion", title: "Conclusion", role: "conclusion", order: 4 },
    ].map((sec) => ({
      ...sec,
      status: "open",
      prose: "",
      sentences: [],
      notes: [],
      sectionVersion: 1,
      lastStudentEditAt: null,
      updatedAt: now,
      updatedBy: "pau",
    })),
  };
}

beforeEach(() => {
  resetFakeDb();
  mockGrokChatJson.mockReset();
  mockHasGrokKey.mockReturnValue(true);
});

describe("#505 (QA 275): bare paragraph-count label, assignment capture turn, and Organization wording", () => {
  it("treats bare paragraph-count labels as whole-paper format labels without breaking real sections", () => {
    expect(isWholePaperLabel("5 paragraph")).toBe(true);
    expect(isWholePaperLabel("5-paragraph")).toBe(true);
    expect(isWholePaperLabel("five paragraphs")).toBe(true);
    expect(isWholePaperLabel("a 5-paragraph")).toBe(true);
    expect(isWholePaperLabel("three paragraphs")).toBe(true);

    // Real section labels stay sections.
    expect(isWholePaperLabel("three body paragraphs")).toBe(false);
    expect(isWholePaperLabel("Body paragraph 1")).toBe(false);
    expect(isWholePaperLabel("Paragraph 1")).toBe(false);
    expect(isWholePaperLabel("1 paragraph summary")).toBe(false);
    expect(isWholePaperLabel("two paragraphs")).toBe(false);
    expect(isWholePaperLabel("Introduction")).toBe(false);

    const req = emptyRequirements();
    req.paperType = extractedField("argumentative essay", 0.9);
    req.length = extractedField({ wordsMin: 800, wordsMax: 800, raw: "800 words" }, 0.9);
    req.structuralRequirements = extractedField(["5 paragraph"], 0.9);
    expect(
      buildInitialOutlineFromAssignment({ requirements: req, rawText: QA275_ASSIGNMENT_MESSAGE }).map((s) => s.title),
    ).toEqual(EXPECTED_TITLES);
  });

  it("captureAssignmentFromChat builds Introduction, Body 1, Body 2, Body 3, Conclusion when live parse returns ['5 paragraph']", async () => {
    mockGrokChatJson.mockResolvedValue(qa275ParseResponse(["5 paragraph"]));
    const { captureAssignmentFromChat } = await import("@/lib/server/coach/chat-assignment");

    const captured = await captureAssignmentFromChat(makeFakeSupabase(), {
      paperId: PAPER_ID,
      userId: USER_ID,
      message: QA275_ASSIGNMENT_MESSAGE,
      doc: createEmptySharedDocument(PAPER_ID),
      assignmentRawText: null,
      later: () => undefined,
    });

    expect(captured).not.toBeNull();
    expect(captured!.document.sections.map((s) => s.title)).toEqual(EXPECTED_TITLES);
    expect(captured!.document.sections.map((s) => s.id)).toEqual([
      "intro",
      "body-1",
      "body-2",
      "body-3",
      "conclusion",
    ]);
  });

  it("does not save the assignment message as a paper sentence on the turn where the assignment is captured", async () => {
    mockGrokChatJson.mockResolvedValue(qa275ParseResponse(["5 paragraph"]));
    const supabase = makeFakeSupabase();
    const { captureAssignmentFromChat } = await import("@/lib/server/coach/chat-assignment");
    const { applyContinuousTurnSideEffects } = await import("@/lib/server/coach/continuous-apply");

    const captured = await captureAssignmentFromChat(supabase, {
      paperId: PAPER_ID,
      userId: USER_ID,
      message: QA275_ASSIGNMENT_MESSAGE,
      doc: createEmptySharedDocument(PAPER_ID),
      assignmentRawText: null,
      later: () => undefined,
    });
    expect(captured).not.toBeNull();

    // Even when the bookkeeping payload says "none" (which previously triggered finishedPaperSentence)
    // or "paper_sentence", the assignment-capture turn must not save the assignment prompt as prose.
    for (const paragraphIntent of ["none", "paper_sentence"] as const) {
      const planned = planContinuousDocumentOps({
        doc: captured!.document,
        studentMessage: QA275_ASSIGNMENT_MESSAGE,
        payload: parseContinuousTurnOutput({
          paragraphIntent,
          targetSectionId: "intro",
          studentTextToPlace: paragraphIntent === "paper_sentence" ? QA275_ASSIGNMENT_MESSAGE : "",
        }),
        assignmentCapturedThisTurn: true,
      });
      expect(planned.studentOps).toEqual([]);
      expect(planned.placedSentences).toEqual([]);
      expect(planned.pauOps).toEqual([]);
      expect(planned.decision.reason).toBe("assignment_captured");
    }

    const applied = await applyContinuousTurnSideEffects(supabase, {
      paperId: PAPER_ID,
      userId: USER_ID,
      sharedDoc: captured!.document,
      assignmentRow: { raw_text: QA275_ASSIGNMENT_MESSAGE, requirements: captured!.requirements },
      studentMessage: QA275_ASSIGNMENT_MESSAGE,
      payload: parseContinuousTurnOutput({
        paragraphIntent: "none",
        targetSectionId: "intro",
      }),
      corrections: extractAssignmentCorrections({ message: QA275_ASSIGNMENT_MESSAGE }),
      assignmentCapturedThisTurn: true,
    });
    expect(applied.docUpdated).toBe(false);
    expect(applied.document.sections.flatMap((s) => s.sentences)).toEqual([]);
  });

  it("Organization grade row does not claim separate sections when the draft has one section or none", () => {
    const req = emptyRequirements();
    req.paperType = extractedField("argumentative essay", 0.9);
    req.structuralRequirements = extractedField(["5 paragraph"], 0.9);

    const oneSection = buildCriterionAssessment({
      requirements: req,
      sections: [{ key: "5-paragraph", title: "5 paragraph", status: "confirmed" }],
      sectionResults: [
        {
          sectionKey: "5-paragraph",
          title: "5 paragraph",
          scorePercent: 40,
          note: "Thesis is present, but the section lacks supporting evidence.",
          meetsBar: false,
        },
      ],
      openSectionTitles: [],
      drafts: { "5-paragraph": "Schools should start later because teens need sleep." },
    });
    const orgOne = oneSection.criteria.find((row) => row.name === "Organization");
    expect(orgOne).toBeDefined();
    expect(orgOne!.works).not.toMatch(/separate sections|not piled into one block|separates ideas/i);
    expect(orgOne!.works).toMatch(/one section/i);

    const zeroSections = buildCriterionAssessment({
      requirements: req,
      sections: [],
      sectionResults: [],
      openSectionTitles: ["Introduction"],
      drafts: {},
    });
    const orgZero = zeroSections.criteria.find((row) => row.name === "Organization");
    expect(orgZero).toBeDefined();
    expect(orgZero!.works).not.toMatch(/separate sections|not piled into one block|separates ideas/i);
  });
});

describe("#500 (QA 275): at most one flow flag per sentence while keeping citation section flags and aligned counts", () => {
  const sentences: LocatedSentence[] = [
    { globalIndex: 0, sectionKey: "5-paragraph", sectionTitle: "5 paragraph", sectionKind: "other", sentenceIndex: 0, text: "Schools should start at 9 instead of 7:30 because teens need more sleep, get better grades, and can get to school more safely." },
    { globalIndex: 1, sectionKey: "5-paragraph", sectionTitle: "5 paragraph", sectionKind: "other", sentenceIndex: 1, text: "At 6 a.m. my alarm feels like a fire drill" },
    { globalIndex: 2, sectionKey: "5-paragraph", sectionTitle: "5 paragraph", sectionKind: "other", sentenceIndex: 2, text: "Pineapple pizza is the best food ever." },
    { globalIndex: 3, sectionKey: "5-paragraph", sectionTitle: "5 paragraph", sectionKind: "other", sentenceIndex: 3, text: "Teens who get more sleep are less likely to crash while driving to school." },
  ];

  const flagsWithDuplicateSentence: FlowFlag[] = [
    {
      id: "thesis_support:5-paragraph:1:0",
      type: "thesis_support",
      sectionKey: "5-paragraph",
      sentenceIndex: 1,
      reason: "sentence about alarm does not support any of the three thesis claims",
    },
    {
      id: "logic_fit:5-paragraph:2:2",
      type: "logic_fit",
      sectionKey: "5-paragraph",
      sentenceIndex: 2,
      reason: "pineapple pizza is completely off-topic for the paragraph",
    },
    {
      id: "thesis_support:5-paragraph:2:1",
      type: "thesis_support",
      sectionKey: "5-paragraph",
      sentenceIndex: 2,
      reason: "sentence about pineapple pizza does not support any of the three thesis claims",
    },
    {
      id: "choppy_order:5-paragraph:3:3",
      type: "choppy_order",
      sectionKey: "5-paragraph",
      sentenceIndex: 3,
      reason: "sentence about teen driving safety appears before the general safety sentence",
    },
  ];

  it("dedupes multiple flag types on the same sentence, keeping the first in order", () => {
    const deduped = dedupeFlowFlags(flagsWithDuplicateSentence, sentences);
    expect(deduped.map((f) => f.id)).toEqual([
      "thesis_support:5-paragraph:1:0",
      "logic_fit:5-paragraph:2:2",
      "choppy_order:5-paragraph:3:3",
    ]);

    const sessionFlags = flowFlagsForSession(flagsWithDuplicateSentence, sentences);
    expect(sessionFlags.filter((f) => f.sectionKey === "5-paragraph" && f.sentenceIndex === 2)).toHaveLength(1);
    expect(sessionFlags.map((f) => f.id)).toEqual([
      "thesis_support:5-paragraph:1:0",
      "logic_fit:5-paragraph:2:2",
      "choppy_order:5-paragraph:3:3",
    ]);
  });

  it("keeps section-level citation_claim and paper-level citation_count flags working alongside sentence flags", () => {
    const mixed: FlowFlag[] = [
      {
        id: "transition:5-paragraph:0:0",
        type: "transition",
        sectionKey: "5-paragraph",
        sentenceIndex: 0,
        reason: "Add a smoother bridge into this claim.",
      },
      {
        id: "citation_claim:5-paragraph:0",
        type: "citation_claim",
        sectionKey: "5-paragraph",
        sentenceIndex: 0,
        reason: "Consider citing this claim.",
      },
      {
        id: "citation_claim:section:5-paragraph",
        type: "citation_claim",
        sectionKey: "5-paragraph",
        sentenceIndex: 0,
        reason: "This section follows your reference material pretty closely.",
      },
      {
        id: "citation_claim:section:5-paragraph:dup",
        type: "citation_claim",
        sectionKey: "5-paragraph",
        sentenceIndex: 0,
        reason: "Duplicate section citation flag.",
      },
      {
        id: "citation_count:paper:sources",
        type: "citation_count",
        sectionKey: "5-paragraph",
        sentenceIndex: 0,
        reason: "The assignment asks for at least 1 source.",
      },
    ];

    const deduped = dedupeFlowFlags(mixed, sentences);
    expect(deduped.map((f) => f.id)).toEqual([
      "transition:5-paragraph:0:0",
      "citation_claim:section:5-paragraph",
      "citation_count:paper:sources",
    ]);
  });

  it("keeps progress resolution, closing line, review items, and session view counts aligned", () => {
    const analysis: FlowAnalysis = { v: 1, at: 1797301288149, flags: flagsWithDuplicateSentence };
    const progress: FlowChecksProgress = {
      v: 1,
      resolved: {
        "thesis_support:5-paragraph:1:0": "skipped",
        "logic_fit:5-paragraph:2:2": "skipped",
        "thesis_support:5-paragraph:2:1": "skipped",
        "choppy_order:5-paragraph:3:3": "skipped",
      },
    };
    const sessionFlags = flowFlagsForSession(analysis.flags, sentences);
    expect(allFlagsResolved(sessionFlags, progress)).toBe(true);
    expect(nextUnresolvedFlag(sessionFlags, progress)).toBeNull();
    expect(reviewItems(sessionFlags, progress, sentences)).toHaveLength(3);
    expect(flowClosingLine(sessionFlags, progress)).toBe("That's the end of Flow Check. You skipped 3 flags.");

    const view = buildFlowSessionView({ analysis, progress, sentences, mode: "work" }) as {
      phase: string;
      flagCount: number;
      resolvedCount: number;
      message?: string;
    };
    expect(view.phase).toBe("flow_clean");
    expect(view.flagCount).toBe(3);
    expect(view.resolvedCount).toBe(3);
    expect(view.message).toBe("That's the end of Flow Check. You skipped 3 flags.");
  });
});

describe("P3 (QA 275): strip short lead-in label with colon when placing student sentences", () => {
  const THESIS_BODY =
    "Schools should start at 9 instead of 7:30 because teens need more sleep, get better grades, and can get to school more safely.";

  it("strips short structural lead-in labels followed by a colon while leaving student words and prose colons untouched", () => {
    expect(stripSentenceLeadInLabel(`my thesis: ${THESIS_BODY}`)).toBe(THESIS_BODY);
    expect(stripSentenceLeadInLabel(`thesis: ${THESIS_BODY}`)).toBe(THESIS_BODY);
    expect(stripSentenceLeadInLabel("intro: Every morning, millions of teens wake up exhausted.")).toBe(
      "Every morning, millions of teens wake up exhausted.",
    );
    expect(stripSentenceLeadInLabel("hook: At 6 a.m. my alarm feels like a fire drill.")).toBe(
      "At 6 a.m. my alarm feels like a fire drill.",
    );
    expect(stripSentenceLeadInLabel("body 1: Teens need eight to ten hours of sleep to learn well.")).toBe(
      "Teens need eight to ten hours of sleep to learn well.",
    );
    expect(stripSentenceLeadInLabel("Here is my intro draft: Mandy changed our store culture every week.")).toBe(
      "Mandy changed our store culture every week.",
    );

    // Must not strip non-colon phrases or real prose colons.
    expect(
      stripSentenceLeadInLabel("For my conclusion, weekend car bans make downtown a place for people."),
    ).toBe("For my conclusion, weekend car bans make downtown a place for people.");
    expect(stripSentenceLeadInLabel("At 7:30 a.m. the school bell rings for first period.")).toBe(
      "At 7:30 a.m. the school bell rings for first period.",
    );
    expect(stripSentenceLeadInLabel("Remember this: teens need more sleep to learn.")).toBe(
      "Remember this: teens need more sleep to learn.",
    );
    expect(stripSentenceLeadInLabel("Schools face one choice: start later or watch grades fall.")).toBe(
      "Schools face one choice: start later or watch grades fall.",
    );
    expect(stripSentenceLeadInLabel("In conclusion: later start times save lives.")).toBe(
      "In conclusion: later start times save lives.",
    );
  });

  it("places 'my thesis: ...' without the lead-in label in planContinuousDocumentOps", () => {
    const doc = makeFiveSectionDoc();
    const rawMsg = `my thesis: ${THESIS_BODY}`;

    // When bookkeeping returns paper_sentence with the raw message
    const placedExplicit = planContinuousDocumentOps({
      doc,
      studentMessage: rawMsg,
      payload: parseContinuousTurnOutput({
        paragraphIntent: "paper_sentence",
        targetSectionId: "intro",
        studentTextToPlace: rawMsg,
      }),
    });
    expect(placedExplicit.placedSentences).toEqual([THESIS_BODY]);
    expect(placedExplicit.studentOps).toEqual([
      expect.objectContaining({ type: "insert_sentence", sectionId: "intro", text: THESIS_BODY }),
    ]);

    // When bookkeeping returns none/brainstorm_note and fallback places the finished sentence
    const placedFallback = planContinuousDocumentOps({
      doc,
      studentMessage: rawMsg,
      payload: parseContinuousTurnOutput({
        paragraphIntent: "none",
        targetSectionId: "intro",
      }),
    });
    expect(placedFallback.placedSentences).toEqual([THESIS_BODY]);
    expect(placedFallback.studentOps).toEqual([
      expect.objectContaining({ type: "insert_sentence", sectionId: "intro", text: THESIS_BODY }),
    ]);
  });

  it("strips a lead-in label when promoting an earlier note via 'keep these as sentences'", () => {
    const doc = makeFiveSectionDoc();
    const rawNote = `hook: At 6 a.m. my alarm feels like a fire drill.`;
    doc.sections[0]!.notes.push({
      id: "note_intro_1",
      text: rawNote,
      addressed: false,
      tone: "idea",
      updatedAt: "2026-12-15T02:20:00.000Z",
      updatedBy: "pau",
    });

    const planned = planContinuousDocumentOps({
      doc,
      studentMessage: "keep these as sentences",
      payload: parseContinuousTurnOutput({
        paragraphIntent: "none",
        placeNotesAsSentences: ["note_intro_1"],
      }),
      earlierStudentMessages: [rawNote],
    });
    expect(planned.placedSentences).toEqual(["At 6 a.m. my alarm feels like a fire drill."]);
    expect(planned.studentOps).toEqual([
      expect.objectContaining({
        type: "insert_sentence",
        sectionId: "intro",
        text: "At 6 a.m. my alarm feels like a fire drill.",
      }),
    ]);
  });
});
