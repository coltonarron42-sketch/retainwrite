import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { extractAssignmentCorrections } from "@/lib/assignment/chat-correction";
import { parseAssignmentFallback } from "@/lib/assignment/parse-fallback";
import { emptyRequirements, extractedField } from "@/lib/assignment/schema";
import {
  applyDocumentPatch,
  createEmptySharedDocument,
  parseSharedDocument,
  SHARED_DOCUMENT_FIELD_KEY,
  type DocumentActor,
  type SharedDocumentOp,
} from "@/lib/papers/shared-document";
import { buildInitialOutlineFromAssignment } from "@/lib/skeleton/intake-outline";

const PAPER_ID = "50555555-1111-4111-8111-111111111111";
const USER_ID = "user-p505-test";
const QA274_MESSAGE =
  "my assignment is a 5 paragraph argumentative essay on whether schools should ban phones in class, 800 words, due friday";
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

function flatParseResponse(structuralRequirements: string[]) {
  return {
    ok: true as const,
    model: "grok-4.3",
    text: JSON.stringify({
      course: null,
      instructor: null,
      paperType: "argumentative essay",
      topic: "whether schools should ban phones in class",
      promptQuestion: "Should schools ban phones in class?",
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
      dueDate: "friday",
      rubricCriteria: [],
      otherInstructions: null,
      aiPolicy: "unspecified",
      evidence: {
        topic: "whether schools should ban phones in class",
        length: "800 words",
        citationStyle: null,
        dueDate: "due friday",
        instructor: null,
      },
    }),
  };
}

beforeEach(() => {
  resetFakeDb();
  mockGrokChatJson.mockReset();
  mockHasGrokKey.mockReturnValue(true);
});

describe("#505: fresh paper assignment capture for a 5-paragraph essay", () => {
  it("builds Introduction, Body 1, Body 2, Body 3, Conclusion whether structuralRequirements has '5 paragraph essay', is empty, or comes from fallback", () => {
    const withWholePaperLabel = emptyRequirements();
    withWholePaperLabel.length = extractedField({ wordsMin: 800, wordsMax: 800, raw: "800 words" }, 0.8);
    withWholePaperLabel.structuralRequirements = extractedField(["5 paragraph essay"], 0.8);
    expect(
      buildInitialOutlineFromAssignment({ requirements: withWholePaperLabel, rawText: QA274_MESSAGE }).map(
        (s) => s.title,
      ),
    ).toEqual(EXPECTED_TITLES);

    const withoutStructural = emptyRequirements();
    withoutStructural.length = extractedField({ wordsMin: 800, wordsMax: 800, raw: "800 words" }, 0.8);
    expect(
      buildInitialOutlineFromAssignment({ requirements: withoutStructural, rawText: QA274_MESSAGE }).map(
        (s) => s.title,
      ),
    ).toEqual(EXPECTED_TITLES);

    const fallbackReq = parseAssignmentFallback(QA274_MESSAGE, { allowTopicAndDueDateGuess: false });
    expect(
      buildInitialOutlineFromAssignment({ requirements: fallbackReq, rawText: QA274_MESSAGE }).map((s) => s.title),
    ).toEqual(EXPECTED_TITLES);

    const withRubric = emptyRequirements();
    withRubric.structuralRequirements = extractedField(["5 paragraph essay"], 0.8);
    withRubric.rubricCriteria = extractedField([{ name: "Counterargument", weight: 20 }], 0.8);
    const rubricTitles = buildInitialOutlineFromAssignment({ requirements: withRubric, rawText: QA274_MESSAGE }).map(
      (s) => s.title,
    );
    expect(rubricTitles).not.toContain("5 paragraph essay");
    expect(rubricTitles).toEqual(["Introduction", "Counterargument", "Conclusion"]);
  });

  it("captureAssignmentFromChat creates the 5 Skeleton sections when live parse returns structuralRequirements ['5 paragraph essay']", async () => {
    mockGrokChatJson.mockResolvedValue(flatParseResponse(["5 paragraph essay"]));
    const { captureAssignmentFromChat } = await import("@/lib/server/coach/chat-assignment");
    const backgroundTasks: (() => Promise<void>)[] = [];

    const captured = await captureAssignmentFromChat(makeFakeSupabase(), {
      paperId: PAPER_ID,
      userId: USER_ID,
      message: QA274_MESSAGE,
      doc: createEmptySharedDocument(PAPER_ID),
      assignmentRawText: null,
      later: (task) => backgroundTasks.push(task),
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
    expect(captured!.requirements.topic.value).toBe("whether schools should ban phones in class");
    expect(backgroundTasks).toHaveLength(1);

    const savedRow = fakeDb.autosaves[`${PAPER_ID}:${SHARED_DOCUMENT_FIELD_KEY}`];
    const savedDoc = parseSharedDocument(String(savedRow?.draft_text ?? ""));
    expect(savedDoc?.sections.map((s) => s.title)).toEqual(EXPECTED_TITLES);
  });

  it("captureAssignmentFromChat creates the 5 Skeleton sections when live parse returns empty structuralRequirements", async () => {
    mockGrokChatJson.mockResolvedValue(flatParseResponse([]));
    const { captureAssignmentFromChat } = await import("@/lib/server/coach/chat-assignment");

    const captured = await captureAssignmentFromChat(makeFakeSupabase(), {
      paperId: PAPER_ID,
      userId: USER_ID,
      message: QA274_MESSAGE,
      doc: createEmptySharedDocument(PAPER_ID),
      assignmentRawText: null,
      later: () => undefined,
    });

    expect(captured).not.toBeNull();
    expect(captured!.document.sections.map((s) => s.title)).toEqual(EXPECTED_TITLES);
  });

  it("same-turn applyContinuousTurnSideEffects keeps captured requirements intact instead of wiping them to length and dueDate", async () => {
    mockGrokChatJson.mockResolvedValue(flatParseResponse(["5 paragraph essay"]));
    const supabase = makeFakeSupabase();
    const { captureAssignmentFromChat } = await import("@/lib/server/coach/chat-assignment");
    const { applyContinuousTurnSideEffects } = await import("@/lib/server/coach/continuous-apply");

    const captured = await captureAssignmentFromChat(supabase, {
      paperId: PAPER_ID,
      userId: USER_ID,
      message: QA274_MESSAGE,
      doc: createEmptySharedDocument(PAPER_ID),
      assignmentRawText: null,
      later: () => undefined,
    });
    expect(captured).not.toBeNull();

    const corrections = extractAssignmentCorrections({ message: QA274_MESSAGE });
    expect(corrections.correctedFields).toEqual(expect.arrayContaining(["length", "dueDate"]));

    await applyContinuousTurnSideEffects(supabase, {
      paperId: PAPER_ID,
      userId: USER_ID,
      sharedDoc: captured!.document,
      assignmentRow: { raw_text: QA274_MESSAGE, requirements: captured!.requirements },
      studentMessage: QA274_MESSAGE,
      payload: null,
      corrections,
    });

    const storedReq = fakeDb.assignments[PAPER_ID]?.requirements as Record<string, { value?: unknown }>;
    expect(storedReq.topic?.value).toBe("whether schools should ban phones in class");
    expect(storedReq.paperType?.value).toBe("argumentative essay");
    expect(storedReq.length?.value).toBeTruthy();
    expect(storedReq.dueDate?.value).toBeTruthy();
  });

  it("expands an existing single empty whole-paper section on read, but leaves it untouched when it holds student sentences", () => {
    const emptyWholePaperDoc = {
      ...createEmptySharedDocument(PAPER_ID, { title: "Phones in Class" }),
      sections: [
        {
          id: "5-paragraph-essay",
          title: "5 paragraph essay",
          role: "other",
          order: 0,
          status: "open",
          prose: "",
          sentences: [],
          notes: [
            {
              id: "note-1",
              text: "phones distract kids",
              addressed: false,
              updatedAt: "2026-12-14T01:47:45.000Z",
              updatedBy: "student" as const,
            },
          ],
          sectionVersion: 1,
          lastStudentEditAt: null,
          updatedAt: "2026-12-14T01:47:45.000Z",
          updatedBy: "pau" as const,
        },
      ],
    };

    const expanded = parseSharedDocument(JSON.stringify(emptyWholePaperDoc));
    expect(expanded?.sections.map((s) => s.title)).toEqual(EXPECTED_TITLES);
    expect(expanded?.sections[0]?.notes.map((n) => n.text)).toEqual(["phones distract kids"]);

    const filledWholePaperDoc = {
      ...createEmptySharedDocument(PAPER_ID, { title: "Phones in Class" }),
      sections: [
        {
          id: "5-paragraph-essay",
          title: "5 paragraph essay",
          role: "other",
          order: 0,
          status: "open",
          prose: "Schools should ban phones in class.",
          sentences: [
            {
              id: "s-1",
              text: "Schools should ban phones in class.",
              order: 0,
              sourceIdeaIds: [],
              updatedAt: "2026-12-14T01:48:00.000Z",
              updatedBy: "student" as const,
            },
          ],
          notes: [],
          sectionVersion: 2,
          lastStudentEditAt: "2026-12-14T01:48:00.000Z",
          updatedAt: "2026-12-14T01:48:00.000Z",
          updatedBy: "student" as const,
        },
      ],
    };

    const untouched = parseSharedDocument(JSON.stringify(filledWholePaperDoc));
    expect(untouched?.sections.map((s) => s.id)).toEqual(["5-paragraph-essay"]);
    expect(untouched?.sections[0]?.sentences.map((s) => s.text)).toEqual([
      "Schools should ban phones in class.",
    ]);
  });
});
