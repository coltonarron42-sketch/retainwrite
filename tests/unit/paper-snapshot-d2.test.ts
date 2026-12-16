import fs from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyField, type AssignmentRequirements } from "@/lib/assignment/schema";
import { PAPER_SNAPSHOT_CONTRACT_VERSION } from "@/lib/papers/paper-snapshot";
import {
  loadPaperSnapshotContent,
  UNVERIFIED_LEGACY,
  type LegacyVerification,
} from "@/lib/server/papers/paper-snapshot-content";
import {
  buildD2AssignmentSnapshot,
  buildD2ConversationSnapshot,
  buildD2LegacySnapshot,
  computePaperSnapshotCounts,
  loadPaperSnapshotD2,
} from "@/lib/server/papers/paper-snapshot-d2";

vi.mock("server-only", () => ({}));

const PAPER_ID = "paper-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OWNER_ID = "user-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OTHER_USER_ID = "user-cccc-4ccc-8ccc-cccccccccccc";
const LEGACY_ROLE_KEY = "ki" + "nd";

type TableResponse = {
  data: unknown;
  error: { code?: string; message: string } | null;
};

type QueryFilter = { op: "eq" | "like"; column: string; value: unknown };

type RecordedQuery = {
  table: string;
  methods: string[];
  selectColumns: string | null;
  filters: QueryFilter[];
  orders: Array<{ column: string; opts?: unknown }>;
  maybeSingle: boolean;
};

type WriteCall = {
  table: string | null;
  method: string;
  args: unknown[];
};

type QueryResolver = (query: RecordedQuery) => TableResponse | Promise<TableResponse>;

function filterValue(query: RecordedQuery, column: string, op: "eq" | "like" = "eq"): unknown {
  return query.filters.filter((f) => f.op === op && f.column === column)[0]?.value;
}

function createMockSupabase(resolvers: Partial<Record<string, TableResponse | QueryResolver>>) {
  const queries: RecordedQuery[] = [];
  const writeCalls: WriteCall[] = [];

  const client = {
    rpc: (...args: unknown[]) => {
      writeCalls.push({ table: null, method: "rpc", args });
      throw new Error("Write or RPC method forbidden: rpc");
    },
    from: (table: string) => {
      const record: RecordedQuery = {
        table,
        methods: [],
        selectColumns: null,
        filters: [],
        orders: [],
        maybeSingle: false,
      };
      queries.push(record);

      const resolve = (): Promise<TableResponse> => {
        const entry = resolvers[table];
        if (!entry) {
          return Promise.resolve({ data: null, error: null });
        }
        try {
          const out = typeof entry === "function" ? entry(record) : entry;
          return Promise.resolve(out);
        } catch (err) {
          return Promise.reject(err);
        }
      };

      const forbidWrite = (method: string) => (...args: unknown[]) => {
        record.methods.push(method);
        writeCalls.push({ table, method, args });
        throw new Error(`Write method forbidden: ${table}.${method}`);
      };

      const builder = {
        select: (columns: string) => {
          record.methods.push("select");
          record.selectColumns = columns;
          return builder;
        },
        eq: (column: string, value: unknown) => {
          record.methods.push("eq");
          record.filters.push({ op: "eq", column, value });
          return builder;
        },
        like: (column: string, pattern: string) => {
          record.methods.push("like");
          record.filters.push({ op: "like", column, value: pattern });
          return builder;
        },
        order: (column: string, opts?: unknown) => {
          record.methods.push("order");
          record.orders.push({ column, opts });
          return builder;
        },
        maybeSingle: () => {
          record.methods.push("maybeSingle");
          record.maybeSingle = true;
          return resolve();
        },
        insert: forbidWrite("insert"),
        update: forbidWrite("update"),
        upsert: forbidWrite("upsert"),
        delete: forbidWrite("delete"),
        then: <TResult1 = TableResponse, TResult2 = never>(
          onFulfilled?: ((value: TableResponse) => TResult1 | PromiseLike<TResult1>) | null,
          onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
        ) => resolve().then(onFulfilled, onRejected),
      };

      return builder;
    },
  };

  return {
    supabase: client as unknown as SupabaseClient,
    queries,
    writeCalls,
  };
}

function ownedPaperResolver(paperId = PAPER_ID, ownerId = OWNER_ID): QueryResolver {
  return (q) => {
    const idOk = filterValue(q, "id") === paperId;
    const userOk = filterValue(q, "user_id") === ownerId;
    return idOk && userOk
      ? { data: { id: paperId }, error: null }
      : { data: null, error: null };
  };
}

type AutosaveRowFixture = {
  field_key: string;
  draft_text: string | null;
  updated_at?: string | null;
};

function autosaveResolver(
  rows: readonly AutosaveRowFixture[],
  opts?: {
    errorByKey?: Partial<Record<string, { code?: string; message: string }>>;
    throwByKey?: Partial<Record<string, Error>>;
    draftsError?: { code?: string; message: string };
    draftsThrow?: Error;
  },
): QueryResolver {
  return (q) => {
    const likePattern = filterValue(q, "field_key", "like");
    if (likePattern === "draft:%") {
      if (opts?.draftsThrow) throw opts.draftsThrow;
      if (opts?.draftsError) return { data: null, error: opts.draftsError };
      const matched = rows.filter((r) => r.field_key.startsWith("draft:"));
      return { data: matched, error: null };
    }
    const exactKey = filterValue(q, "field_key", "eq");
    if (typeof exactKey === "string") {
      if (opts?.throwByKey?.[exactKey]) throw opts.throwByKey[exactKey]!;
      if (opts?.errorByKey?.[exactKey]) {
        return { data: null, error: opts.errorByKey[exactKey]! };
      }
      const match = rows.filter((r) => r.field_key === exactKey)[0] ?? null;
      return { data: match, error: null };
    }
    return { data: rows, error: null };
  };
}

function makeFullRequirements(
  overrides?: Partial<AssignmentRequirements>,
): AssignmentRequirements {
  return {
    schemaVersion: "1.0",
    course: { value: "BUS 310", confidence: 0.95, source: "extracted", confirmed: true },
    instructor: { value: "Prof. Dana Ruiz", confidence: 0.9, source: "extracted", confirmed: true },
    paperType: { value: "Argumentative essay", confidence: 0.9, source: "extracted", confirmed: true },
    topic: { value: "Servant leadership in healthcare", confidence: 0.95, source: "extracted", confirmed: true },
    promptQuestion: {
      value: "How does servant leadership improve clinic retention?",
      confidence: 0.95,
      source: "extracted",
      confirmed: true,
    },
    length: {
      value: { pagesMin: 4, pagesMax: 5, wordsMin: 1200, wordsMax: 1500, raw: "4-5 pages" },
      confidence: 0.9,
      source: "extracted",
      confirmed: true,
    },
    citationStyle: { value: "APA 7", confidence: 0.95, source: "extracted", confirmed: true },
    formattingRules: {
      value: ["Double-spaced", "12pt Times New Roman"],
      confidence: 0.85,
      source: "extracted",
      confirmed: false,
    },
    requiredSources: {
      value: {
        countMin: 3,
        countMax: 5,
        types: "Peer-reviewed journal articles",
        scholarlyRequired: true,
        notes: "Published after 2018",
      },
      confidence: 0.9,
      source: "extracted",
      confirmed: true,
    },
    providedReadings: {
      value: [
        {
          title: "The Servant as Leader",
          author: "Robert K. Greenleaf",
          year: "1970",
          url: "https://example.edu/greenleaf",
          notes: "Core course handout",
        },
      ],
      confidence: 0.9,
      source: "extracted",
      confirmed: true,
    },
    providedSources: {
      value: [
        {
          title: "The Servant as Leader",
          author: "Robert K. Greenleaf",
          year: "1970",
          url: "https://example.edu/greenleaf",
          notes: "Core course handout",
        },
        {
          title: "Clinic Burnout Report",
          url: "https://example.edu/burnout",
        },
      ],
      confidence: 0.9,
      source: "student_entered",
      confirmed: true,
    },
    structuralRequirements: {
      value: ["Introduction with thesis", "Three body sections", "Conclusion"],
      confidence: 0.85,
      source: "extracted",
      confirmed: false,
    },
    dueDate: { value: "2026-12-20", confidence: 0.95, source: "extracted", confirmed: true },
    rubricCriteria: {
      value: [
        { name: "Thesis clarity", weight: 30, notes: "Clear claim in introduction" },
        { name: "Evidence quality", weight: 40 },
        { name: "Organization and style", weight: 30, notes: "" },
      ],
      confidence: 0.95,
      source: "extracted",
      confirmed: true,
    },
    otherInstructions: {
      value: "Submit as DOCX",
      confidence: 0.8,
      source: "extracted",
      confirmed: false,
    },
    aiPolicy: { value: "restricted", confidence: 0.8, source: "extracted", confirmed: false },
    language: { value: "English", confidence: 0.9, source: "extracted", confirmed: true },
    ...overrides,
  };
}

function makePartialRequirements(): AssignmentRequirements {
  return {
    schemaVersion: "1.0",
    course: emptyField<string>(),
    paperType: emptyField<string>(),
    topic: { value: "Sleep schedules for teenagers", confidence: 0.85, source: "student_entered", confirmed: true },
    promptQuestion: emptyField<string>(),
    length: emptyField(),
    citationStyle: emptyField(),
    formattingRules: emptyField<string[]>([]),
    requiredSources: emptyField(),
    providedReadings: emptyField([]),
    structuralRequirements: emptyField<string[]>([]),
    dueDate: emptyField<string>(),
    rubricCriteria: emptyField([]),
    otherInstructions: emptyField<string>(),
    aiPolicy: emptyField(),
    language: emptyField(),
  };
}

function makeValidSkeleton(overrides?: Record<string, unknown>) {
  return {
    v: 1,
    paperId: PAPER_ID,
    version: 4,
    title: "Servant Leadership in Healthcare",
    updatedAt: "2026-12-14T16:00:00.000Z",
    updatedBy: "student",
    sections: [
      {
        id: "intro",
        title: "Introduction",
        role: "intro",
        order: 0,
        status: "confirmed",
        sentences: [
          { id: "sent-1", text: "Servant leaders put staff wellbeing first.", order: 0, sourceIdeaIds: [] },
          { id: null, text: "That priority lowers clinic turnover.", order: 1, sourceIdeaIds: [] },
        ],
        notes: [
          { id: "note-1", text: "Already covered in sentence one", addressed: true, tone: "idea" },
          { id: null, text: "Tie thesis to Greenleaf", addressed: false },
        ],
      },
      {
        id: "body1",
        title: "Body 1",
        role: "body",
        order: 1,
        status: "open",
        sentences: [],
        notes: [
          { id: "note-2", text: "Discuss nursing retention survey", addressed: false, tone: "direction" },
        ],
      },
    ],
    ...overrides,
  };
}

function listFilesRecursive(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFilesRecursive(full));
    } else if (entry.isFile() && /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("D2 PaperSnapshot assignment, conversation, counts, and legacy reader", () => {
  it("loads a complete paper with assignment, conversation, counts, legacy, and zero D3/D4 placeholders", async () => {
    const rawAssignmentText = "  BUS 310 Essay Prompt:\nWrite 4-5 pages on servant leadership.  ";
    const fullReqs = makeFullRequirements();
    const rawSkeleton = makeValidSkeleton();
    const rawConversation = {
      v: 1,
      updatedAt: "2026-12-14T16:05:00.000Z",
      turns: [
        {
          id: "t-open",
          who: "pau",
          text: "  Welcome! What draws you to servant leadership?  ",
          channel: "typed",
          sectionKey: null,
          at: "2026-12-14T15:00:00.000Z",
        },
        {
          id: "t-student-1",
          who: "student",
          text: "My sister is a nurse and her manager listens first.",
          channel: "voice",
          sectionKey: "intro",
          at: "2026-12-14T15:01:00.000Z",
        },
        {
          id: "t-ask-1",
          who: "student",
          text: "Why did Flow Check flag my transition?",
          channel: "dictation",
          sectionKey: "body1",
          flagId: "flag-trans-7",
          at: "2026-12-14T16:02:00.000Z",
        },
        {
          id: "t-ask-2",
          who: "pau",
          text: "Line 1.\n\nLine 2.",
          channel: "typed",
          sectionKey: "body1",
          flagId: "flag-trans-7",
          at: "2026-12-14T16:02:10.000Z",
        },
      ],
    };
    const rawPaperContext = {
      v: 1,
      readings: [
        {
          title: "Greenleaf (1970) Excerpt",
          text: "  The servant-leader is servant first.  ",
          at: 1734190000000,
          url: "https://example.edu/greenleaf-pdf",
        },
        {
          title: "Lecture Notes",
          text: "Focus on listening and empathy.",
          at: 1734190100000,
        },
      ],
    };

    const mock = createMockSupabase({
      papers: ownedPaperResolver(),
      paper_autosaves: autosaveResolver([
        { field_key: "shared_document", draft_text: JSON.stringify(rawSkeleton), updated_at: "2026-12-14T16:00:00.000Z" },
        { field_key: "conversation_memory", draft_text: JSON.stringify(rawConversation), updated_at: "2026-12-14T16:05:00.000Z" },
        { field_key: "paper_context", draft_text: JSON.stringify(rawPaperContext), updated_at: "2026-12-14T15:00:00.000Z" },
      ]),
      paper_draft_sentences: { data: [], error: null },
      assignments: {
        data: { raw_text: rawAssignmentText, requirements: fullReqs },
        error: null,
      },
      assignment_files: {
        data: [
          { kind: "file", filename: "BUS310_Prompt.pdf", mime: "application/pdf" },
          { kind: "paste", filename: null, mime: null },
          { kind: "link", filename: null, mime: null },
          {
            kind: "file",
            filename: "Rubric.docx",
            mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          },
        ],
        error: null,
      },
    });

    const result = await loadPaperSnapshotD2(mock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
    });

    expect(result.found).toBe(true);
    if (!result.found) return;
    const snap = result.snapshot;

    expect(snap.contractVersion).toBe(6);
    expect(snap.status).toBe("ok");
    expect(snap.source.kind).toBe("skeleton");
    expect(snap.title).toBe("Servant Leadership in Healthcare");

    // Assignment fields preserved verbatim and projected without duplication
    expect(snap.assignment.status).toBe("ok");
    expect(snap.assignment.rawText).toBe(rawAssignmentText);
    expect(snap.assignment.requirements).toEqual(fullReqs);
    expect(snap.assignment.rubric).toEqual([
      { name: "Thesis clarity", weight: 30, notes: "Clear claim in introduction" },
      { name: "Evidence quality", weight: 40 },
      { name: "Organization and style", weight: 30, notes: "" },
    ]);
    expect(snap.assignment.providedSources).toEqual([
      {
        title: "The Servant as Leader",
        author: "Robert K. Greenleaf",
        year: "1970",
        url: "https://example.edu/greenleaf",
        notes: "Core course handout",
      },
      {
        title: "Clinic Burnout Report",
        url: "https://example.edu/burnout",
      },
    ]);
    expect(snap.assignment.requiredSources).toEqual({
      countMin: 3,
      countMax: 5,
      types: "Peer-reviewed journal articles",
      scholarlyRequired: true,
      notes: "Published after 2018",
    });
    expect(snap.assignment.files).toEqual([
      { filename: "BUS310_Prompt.pdf", mime: "application/pdf" },
      {
        filename: "Rubric.docx",
        mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      },
    ]);
    expect(snap.assignment.readings).toEqual([
      {
        title: "Greenleaf (1970) Excerpt",
        text: "  The servant-leader is servant first.  ",
        url: "https://example.edu/greenleaf-pdf",
      },
      {
        title: "Lecture Notes",
        text: "Focus on listening and empathy.",
      },
    ]);
    expect(snap.assignment.limitations).toEqual([]);
    expect(snap.assignment.components).toEqual({
      rawText: "ok",
      requirements: "ok",
      rubric: "ok",
      providedSources: "ok",
      requiredSources: "ok",
      files: "ok",
      readings: "ok",
    });

    // Unified conversation: exact order, verbatim text, Ask-panel turns, reliable channels
    expect(snap.conversation).toEqual({
      status: "ok",
      turns: [
        {
          id: "t-open",
          who: "pau",
          text: "  Welcome! What draws you to servant leadership?  ",
          at: "2026-12-14T15:00:00.000Z",
          sectionKey: null,
          flagId: null,
          channel: "unknown",
        },
        {
          id: "t-student-1",
          who: "student",
          text: "My sister is a nurse and her manager listens first.",
          at: "2026-12-14T15:01:00.000Z",
          sectionKey: "intro",
          flagId: null,
          channel: "voice",
        },
        {
          id: "t-ask-1",
          who: "student",
          text: "Why did Flow Check flag my transition?",
          at: "2026-12-14T16:02:00.000Z",
          sectionKey: "body1",
          flagId: "flag-trans-7",
          channel: "dictation",
        },
        {
          id: "t-ask-2",
          who: "pau",
          text: "Line 1.\n\nLine 2.",
          at: "2026-12-14T16:02:10.000Z",
          sectionKey: "body1",
          flagId: "flag-trans-7",
          channel: "unknown",
        },
      ],
      excludedMalformedCount: 0,
      limitations: [],
    });

    // Counts from D1 authoritative sections (includes null-id sentence & note, excludes addressed note)
    expect(snap.counts).toEqual({
      sentences: 2,
      openNotes: 2,
      emptySectionIds: ["body1"],
    });

    // Skeleton paper: legacy block is explicitly not applicable and legacy reads are skipped
    expect(snap.legacy).toEqual({
      status: "not_applicable",
      usedFallback: false,
      hasLoopSession: null,
      legacyDraftSectionIds: null,
    });
    expect(result.diagnostics).toEqual({
      sharedDocumentPresent: true,
      revisionsPresent: null,
      hasLoopSession: null,
      legacyDraftSectionIds: null,
      verificationStatus: "not_applicable",
    });

    const queriedTables = mock.queries.map((q) => q.table);
    expect(queriedTables).not.toContain("paper_draft_sentences");
    const autosaveKeys = mock.queries
      .filter((q) => q.table === "paper_autosaves")
      .map((q) => filterValue(q, "field_key", "eq") ?? filterValue(q, "field_key", "like"));
    expect(autosaveKeys).not.toContain("loop_session");
    expect(autosaveKeys).not.toContain("draft:%");
    expect(autosaveKeys).not.toContain("shared_document:revisions");

    // No D3 or D4 placeholders
    expect("flow" in snap).toBe(false);
    expect("grade" in snap).toBe(false);
    expect("contentHash" in snap.source).toBe(false);
    expect("diagnostics" in snap).toBe(false);

    // Zero writes, every query scoped by user_id
    expect(mock.writeCalls).toEqual([]);
    for (const query of mock.queries) {
      expect(filterValue(query, "user_id")).toBe(OWNER_ID);
    }
  });

  it("handles partially populated assignments without manufacturing missing academic fields", () => {
    const partial = makePartialRequirements();
    const out = buildD2AssignmentSnapshot({
      assignmentRead: {
        ok: true,
        value: {
          raw_text: "Write about teen sleep schedules.",
          requirements: partial,
        },
      },
      filesRead: { ok: true, value: [] },
      paperContextRead: { ok: true, value: null },
    });

    expect(out.status).toBe("ok");
    expect(out.rawText).toBe("Write about teen sleep schedules.");
    expect(out.requirements).toEqual(partial);
    expect(out.requirements?.citationStyle.value).toBeNull();
    expect(out.requirements?.dueDate.value).toBeNull();
    expect(out.rubric).toEqual([]);
    expect(out.providedSources).toEqual([]);
    expect(out.requiredSources).toBeNull();
    expect(out.files).toEqual([]);
    expect(out.readings).toEqual([]);
    expect(out.limitations).toEqual([]);
    expect(out.components).toEqual({
      rawText: "ok",
      requirements: "ok",
      rubric: "empty",
      providedSources: "empty",
      requiredSources: "empty",
      files: "empty",
      readings: "not_started",
    });
  });

  it("distinguishes confirmed not_started assignment from existing empty assignment row", () => {
    const notStarted = buildD2AssignmentSnapshot({
      assignmentRead: { ok: true, value: null },
      filesRead: { ok: true, value: [] },
      paperContextRead: { ok: true, value: null },
    });
    expect(notStarted.status).toBe("not_started");
    expect(notStarted.rawText).toBeNull();
    expect(notStarted.requirements).toBeNull();
    expect(notStarted.limitations).toEqual([]);
    expect(notStarted.components).toEqual({
      rawText: "not_started",
      requirements: "not_started",
      rubric: "not_started",
      providedSources: "not_started",
      requiredSources: "not_started",
      files: "not_started",
      readings: "not_started",
    });

    // paper_context present without readings and no assignments row still reports assignment not_started
    const contextWithoutReadings = buildD2AssignmentSnapshot({
      assignmentRead: { ok: true, value: null },
      filesRead: { ok: true, value: [] },
      paperContextRead: {
        ok: true,
        value: { field_key: "paper_context", draft_text: JSON.stringify({ v: 1, northstar: true }) },
      },
    });
    expect(contextWithoutReadings.status).toBe("not_started");
    expect(contextWithoutReadings.components.readings).toBe("empty");

    // Existing assignments row with Postgres default raw_text "" and requirements {}
    const emptyRow = buildD2AssignmentSnapshot({
      assignmentRead: { ok: true, value: { raw_text: "", requirements: {} } },
      filesRead: { ok: true, value: [] },
      paperContextRead: { ok: true, value: null },
    });
    expect(emptyRow.status).toBe("empty");
    expect(emptyRow.rawText).toBe("");
    expect(emptyRow.requirements).toBeNull();
    expect(emptyRow.limitations).toEqual([]);
    expect(emptyRow.components).toEqual({
      rawText: "empty",
      requirements: "empty",
      rubric: "empty",
      providedSources: "empty",
      requiredSources: "empty",
      files: "empty",
      readings: "not_started",
    });
  });

  it("preserves rawText, files, and readings when requirements JSON is malformed and never invents defaults", () => {
    const out = buildD2AssignmentSnapshot({
      assignmentRead: {
        ok: true,
        value: {
          raw_text: "Original instructor prompt stays intact.",
          requirements: { schemaVersion: "1.0", topic: "broken-not-a-field-object" },
        },
      },
      filesRead: {
        ok: true,
        value: [{ kind: "file", filename: "syllabus.pdf", mime: "application/pdf" }],
      },
      paperContextRead: {
        ok: true,
        value: {
          field_key: "paper_context",
          draft_text: JSON.stringify({
            v: 1,
            readings: [{ title: "Chapter 2", text: "Key excerpt", at: 1 }],
          }),
        },
      },
    });

    expect(out.status).toBe("partial");
    expect(out.rawText).toBe("Original instructor prompt stays intact.");
    expect(out.requirements).toBeNull();
    expect(out.rubric).toEqual([]);
    expect(out.providedSources).toEqual([]);
    expect(out.requiredSources).toBeNull();
    expect(out.files).toEqual([{ filename: "syllabus.pdf", mime: "application/pdf" }]);
    expect(out.readings).toEqual([{ title: "Chapter 2", text: "Key excerpt" }]);
    expect(out.components).toEqual({
      rawText: "ok",
      requirements: "unavailable",
      rubric: "unavailable",
      providedSources: "unavailable",
      requiredSources: "unavailable",
      files: "ok",
      readings: "ok",
    });
    expect(out.limitations).toEqual([
      { component: "requirements", reason: "malformed" },
      { component: "rubric", reason: "malformed" },
      { component: "providedSources", reason: "malformed" },
      { component: "requiredSources", reason: "malformed" },
    ]);
  });

  it("handles malformed raw_text, malformed assignment_files, and malformed paper_context separately", () => {
    const fullReqs = makeFullRequirements();

    const badRawText = buildD2AssignmentSnapshot({
      assignmentRead: { ok: true, value: { raw_text: 999, requirements: fullReqs } },
      filesRead: { ok: true, value: [] },
      paperContextRead: { ok: true, value: null },
    });
    expect(badRawText.status).toBe("partial");
    expect(badRawText.rawText).toBeNull();
    expect(badRawText.requirements).toEqual(fullReqs);
    expect(badRawText.components.rawText).toBe("unavailable");
    expect(badRawText.components.requirements).toBe("ok");
    expect(badRawText.limitations).toEqual([{ component: "rawText", reason: "malformed" }]);

    const badFiles = buildD2AssignmentSnapshot({
      assignmentRead: { ok: true, value: { raw_text: "Prompt", requirements: fullReqs } },
      filesRead: { ok: true, value: [{ kind: "file", filename: 123, mime: "application/pdf" }] },
      paperContextRead: { ok: true, value: null },
    });
    expect(badFiles.status).toBe("partial");
    expect(badFiles.rawText).toBe("Prompt");
    expect(badFiles.requirements).toEqual(fullReqs);
    expect(badFiles.files).toEqual([]);
    expect(badFiles.components.files).toBe("unavailable");
    expect(badFiles.limitations).toEqual([
      { component: "files", reason: "malformed", excludedCount: 1 },
    ]);

    const malformedEnvelopeContexts = [
      "",
      "{broken-json",
      JSON.stringify({ v: 2, readings: [] }),
      JSON.stringify({ v: 1, readings: "not-an-array" }),
    ];
    for (const payload of malformedEnvelopeContexts) {
      const badCtx = buildD2AssignmentSnapshot({
        assignmentRead: { ok: true, value: { raw_text: "Prompt", requirements: fullReqs } },
        filesRead: { ok: true, value: [{ kind: "file", filename: "a.pdf", mime: "application/pdf" }] },
        paperContextRead: { ok: true, value: { field_key: "paper_context", draft_text: payload } },
      });
      expect(badCtx.status).toBe("partial");
      expect(badCtx.rawText).toBe("Prompt");
      expect(badCtx.files).toEqual([{ filename: "a.pdf", mime: "application/pdf" }]);
      expect(badCtx.readings).toEqual([]);
      expect(badCtx.components.readings).toBe("unavailable");
      expect(badCtx.limitations).toEqual([{ component: "readings", reason: "malformed" }]);
    }

    const malformedEntryContexts = [
      JSON.stringify({ v: 1, readings: [{ title: "Valid", text: 42 }] }),
      JSON.stringify({ v: 1, readings: [{ title: "Valid", text: "Body", url: 100 }] }),
    ];
    for (const payload of malformedEntryContexts) {
      const badCtx = buildD2AssignmentSnapshot({
        assignmentRead: { ok: true, value: { raw_text: "Prompt", requirements: fullReqs } },
        filesRead: { ok: true, value: [{ kind: "file", filename: "a.pdf", mime: "application/pdf" }] },
        paperContextRead: { ok: true, value: { field_key: "paper_context", draft_text: payload } },
      });
      expect(badCtx.status).toBe("partial");
      expect(badCtx.rawText).toBe("Prompt");
      expect(badCtx.files).toEqual([{ filename: "a.pdf", mime: "application/pdf" }]);
      expect(badCtx.readings).toEqual([]);
      expect(badCtx.components.readings).toBe("unavailable");
      expect(badCtx.limitations).toEqual([
        { component: "readings", reason: "malformed", excludedCount: 1 },
      ]);
    }
  });

  it("preserves notes-only requiredSources without inventing counts, types, or flags", () => {
    const baseEmpty: AssignmentRequirements = {
      ...makePartialRequirements(),
      topic: emptyField<string>(),
      requiredSources: {
        value: { notes: "Must include two primary sources published after 2020" },
        confidence: 0.9,
        source: "extracted",
        confirmed: true,
      },
    };

    const out = buildD2AssignmentSnapshot({
      assignmentRead: { ok: true, value: { raw_text: "", requirements: baseEmpty } },
      filesRead: { ok: true, value: [] },
      paperContextRead: { ok: true, value: null },
    });

    expect(out.status).toBe("ok");
    expect(out.components.requirements).toBe("ok");
    expect(out.components.requiredSources).toBe("ok");
    expect(out.requiredSources).toEqual({
      notes: "Must include two primary sources published after 2020",
    });
    expect("countMin" in (out.requiredSources ?? {})).toBe(false);
    expect("countMax" in (out.requiredSources ?? {})).toBe(false);
    expect("types" in (out.requiredSources ?? {})).toBe(false);
    expect("scholarlyRequired" in (out.requiredSources ?? {})).toBe(false);

    // Blank notes alone stays empty (null)
    const blankNotesOnly: AssignmentRequirements = {
      ...baseEmpty,
      requiredSources: {
        value: { notes: "   " },
        confidence: 0.5,
        source: "extracted",
        confirmed: false,
      },
    };
    const blankOut = buildD2AssignmentSnapshot({
      assignmentRead: { ok: true, value: { raw_text: "", requirements: blankNotesOnly } },
      filesRead: { ok: true, value: [] },
      paperContextRead: { ok: true, value: null },
    });
    expect(blankOut.status).toBe("empty");
    expect(blankOut.components.requiredSources).toBe("empty");
    expect(blankOut.requiredSources).toBeNull();
  });

  it("recovers valid assignment files and course readings in order when neighboring entries are malformed", () => {
    const mixedFilesAndReadings = buildD2AssignmentSnapshot({
      assignmentRead: { ok: true, value: { raw_text: "Essay prompt", requirements: {} } },
      filesRead: {
        ok: true,
        value: [
          { kind: "file", filename: "First.pdf", mime: "application/pdf" },
          { kind: "paste", filename: null, mime: null },
          { kind: "link", filename: null, mime: null },
          null as unknown as { kind?: unknown; filename?: unknown; mime?: unknown },
          { kind: "file", filename: "   ", mime: "text/plain" },
          { kind: "file", filename: null, mime: "application/pdf" },
          { kind: "file", filename: null, mime: null },
          { kind: "file", filename: "MissingMime.docx", mime: null },
          { kind: "file", filename: "BlankMime.docx", mime: "   " },
          { kind: "file", filename: 42, mime: "application/pdf" },
          { kind: "file", filename: "BadMime.docx", mime: 999 },
          { filename: "MissingType.pdf", mime: "application/pdf" },
          { kind: "mystery", filename: "UnknownType.pdf", mime: "application/pdf" },
          {
            kind: "file",
            filename: "Second.docx",
            mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          },
        ],
      },
      paperContextRead: {
        ok: true,
        value: {
          field_key: "paper_context",
          draft_text: JSON.stringify({
            v: 1,
            readings: [
              { title: "Reading One", text: "First excerpt.", url: "https://example.edu/1" },
              null,
              { title: 123, text: "Bad title" },
              { title: "Bad url", text: "Body", url: 500 },
              { title: "Reading Two", text: "  Second excerpt.  " },
            ],
          }),
        },
      },
    });

    expect(mixedFilesAndReadings.status).toBe("partial");
    expect(mixedFilesAndReadings.files).toEqual([
      { filename: "First.pdf", mime: "application/pdf" },
      { filename: "MissingMime.docx", mime: null },
      { filename: "BlankMime.docx", mime: null },
      {
        filename: "Second.docx",
        mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      },
    ]);
    expect(mixedFilesAndReadings.components.files).toBe("partial");
    expect(mixedFilesAndReadings.readings).toEqual([
      { title: "Reading One", text: "First excerpt.", url: "https://example.edu/1" },
      { title: "Reading Two", text: "  Second excerpt.  " },
    ]);
    expect(mixedFilesAndReadings.components.readings).toBe("partial");
    expect(mixedFilesAndReadings.limitations).toEqual([
      { component: "files", reason: "malformed", excludedCount: 8 },
      { component: "readings", reason: "malformed", excludedCount: 3 },
    ]);

    // All entries malformed with no other content -> unavailable (never confirmed empty)
    const allBadNoOtherContent = buildD2AssignmentSnapshot({
      assignmentRead: { ok: true, value: { raw_text: "", requirements: {} } },
      filesRead: {
        ok: true,
        value: [
          { kind: "file", filename: "   ", mime: "text/plain" },
          { kind: "file", filename: null, mime: null },
        ],
      },
      paperContextRead: {
        ok: true,
        value: {
          field_key: "paper_context",
          draft_text: JSON.stringify({
            v: 1,
            readings: [null, { title: "Missing text" }],
          }),
        },
      },
    });
    expect(allBadNoOtherContent.status).toBe("unavailable");
    expect(allBadNoOtherContent.files).toEqual([]);
    expect(allBadNoOtherContent.readings).toEqual([]);
    expect(allBadNoOtherContent.components.files).toBe("unavailable");
    expect(allBadNoOtherContent.components.readings).toBe("unavailable");
    expect(allBadNoOtherContent.limitations).toEqual([
      { component: "files", reason: "malformed", excludedCount: 2 },
      { component: "readings", reason: "malformed", excludedCount: 2 },
    ]);
  });

  it("handles conversation channels, missing metadata, Ask-panel turns, >200 turns, and empty vs unavailable", () => {
    // Missing row -> not_started
    expect(buildD2ConversationSnapshot({ ok: true, value: null })).toEqual({
      status: "not_started",
      turns: [],
      excludedMalformedCount: 0,
      limitations: [],
    });

    // Query error -> unavailable (never not_started or empty)
    expect(buildD2ConversationSnapshot({ ok: false })).toEqual({
      status: "unavailable",
      turns: [],
      excludedMalformedCount: null,
      limitations: [{ reason: "query_failed" }],
    });

    // Present row with zero turns -> empty
    expect(
      buildD2ConversationSnapshot({
        ok: true,
        value: {
          field_key: "conversation_memory",
          draft_text: JSON.stringify({ v: 1, turns: [], updatedAt: "" }),
        },
      }),
    ).toEqual({
      status: "empty",
      turns: [],
      excludedMalformedCount: 0,
      limitations: [],
    });

    // Malformed envelope payloads -> unavailable with null excluded count (not measurable)
    const badEnvelopePayloads: Array<string | null> = [
      null,
      "",
      "   ",
      "{not-json",
      "[]",
      JSON.stringify({ v: 2, turns: [] }),
      JSON.stringify({ v: 1, turns: "not-array" }),
    ];
    for (const draftText of badEnvelopePayloads) {
      expect(
        buildD2ConversationSnapshot({
          ok: true,
          value: { field_key: "conversation_memory", draft_text: draftText },
        }),
      ).toEqual({
        status: "unavailable",
        turns: [],
        excludedMalformedCount: null,
        limitations: [{ reason: "malformed" }],
      });
    }

    // All entries malformed (zero valid turns recovered) -> unavailable with measured count (never empty)
    const allBadEntryPayloads: string[] = [
      JSON.stringify({ v: 1, turns: [null] }),
      JSON.stringify({ v: 1, turns: [{ who: "system", text: "Hi" }] }),
      JSON.stringify({ v: 1, turns: [{ who: "student", text: 123 }] }),
    ];
    for (const draftText of allBadEntryPayloads) {
      expect(
        buildD2ConversationSnapshot({
          ok: true,
          value: { field_key: "conversation_memory", draft_text: draftText },
        }),
      ).toEqual({
        status: "unavailable",
        turns: [],
        excludedMalformedCount: 1,
        limitations: [{ reason: "malformed", excludedCount: 1 }],
      });
    }

    // Missing metadata + mixed channels + verbatim text + Ask-panel turns
    const longText = "  Long   verbatim   text.\n\n\n" + "a".repeat(6500) + "  ";
    const mixed = buildD2ConversationSnapshot({
      ok: true,
      value: {
        field_key: "conversation_memory",
        draft_text: JSON.stringify({
          v: 1,
          updatedAt: "2026-12-14T10:00:00.000Z",
          turns: [
            { who: "student", text: "No id, no timestamp, no channel." },
            { id: "   ", who: "pau", text: "Blank id and empty at.", at: "", channel: "typed" },
            { id: "v-1", who: "student", text: "Spoken aloud.", at: "2026-12-14T10:01:00.000Z", channel: "voice", sectionKey: "intro" },
            { id: "d-1", who: "student", text: "Dictated thought.", at: "2026-12-14T10:02:00.000Z", channel: "dictation", sectionKey: "body1", flagId: "flag-9" },
            { id: "u-1", who: "pau", text: longText, at: "2026-12-14T10:03:00.000Z", channel: "legacy_unknown", sectionKey: "   ", flagId: "" },
          ],
        }),
      },
    });

    expect(mixed.status).toBe("ok");
    expect(mixed.turns).toEqual([
      {
        id: null,
        who: "student",
        text: "No id, no timestamp, no channel.",
        at: null,
        sectionKey: null,
        flagId: null,
        channel: "unknown",
      },
      {
        id: null,
        who: "pau",
        text: "Blank id and empty at.",
        at: null,
        sectionKey: null,
        flagId: null,
        channel: "unknown",
      },
      {
        id: "v-1",
        who: "student",
        text: "Spoken aloud.",
        at: "2026-12-14T10:01:00.000Z",
        sectionKey: "intro",
        flagId: null,
        channel: "voice",
      },
      {
        id: "d-1",
        who: "student",
        text: "Dictated thought.",
        at: "2026-12-14T10:02:00.000Z",
        sectionKey: "body1",
        flagId: "flag-9",
        channel: "dictation",
      },
      {
        id: "u-1",
        who: "pau",
        text: longText,
        at: "2026-12-14T10:03:00.000Z",
        sectionKey: null,
        flagId: null,
        channel: "unknown",
      },
    ]);

    // Does not truncate >200 stored turns on read
    const manyTurns = Array.from({ length: 225 }, (_, slot) => ({
      id: `turn-${slot}`,
      who: slot % 2 === 0 ? "student" : "pau",
      text: `Message ${slot}`,
      channel: "typed",
      at: "2026-12-14T10:00:00.000Z",
    }));
    const largeConv = buildD2ConversationSnapshot({
      ok: true,
      value: {
        field_key: "conversation_memory",
        draft_text: JSON.stringify({ v: 1, turns: manyTurns, updatedAt: "" }),
      },
    });
    expect(largeConv.status).toBe("ok");
    expect(largeConv.turns).toHaveLength(225);
    expect(largeConv.turns[0]?.id).toBe("turn-0");
    expect(largeConv.turns[224]?.id).toBe("turn-224");
    expect(largeConv.excludedMalformedCount).toBe(0);
    expect(largeConv.limitations).toEqual([]);
  });

  it("recovers 199 valid conversation turns in order when 1 turn is malformed", () => {
    const rawTurns: unknown[] = [];
    for (let slot = 0; slot < 200; slot += 1) {
      if (slot === 100) {
        rawTurns.push({ id: "corrupt-100", who: "system", text: 999 });
        continue;
      }
      rawTurns.push({
        id: slot % 10 === 0 ? null : `turn-${slot}`,
        who: slot % 2 === 0 ? "student" : "pau",
        text: `Turn content ${slot}`,
        channel: slot % 3 === 0 ? "voice" : slot % 3 === 1 ? "dictation" : "typed",
        at: "2026-12-14T10:00:00.000Z",
      });
    }

    const recovered = buildD2ConversationSnapshot({
      ok: true,
      value: {
        field_key: "conversation_memory",
        draft_text: JSON.stringify({ v: 1, turns: rawTurns, updatedAt: "2026-12-14T10:00:00.000Z" }),
      },
    });

    expect(recovered.status).toBe("partial");
    expect(recovered.turns).toHaveLength(199);
    expect(recovered.excludedMalformedCount).toBe(1);
    expect(recovered.limitations).toEqual([{ reason: "malformed", excludedCount: 1 }]);
    expect(recovered.turns[0]?.id).toBeNull();
    expect(recovered.turns[0]?.text).toBe("Turn content 0");
    expect(recovered.turns[0]?.channel).toBe("voice");
    expect(recovered.turns[99]?.id).toBe("turn-99");
    expect(recovered.turns[100]?.id).toBe("turn-101");
    expect(recovered.turns[198]?.id).toBe("turn-199");
    expect(recovered.turns[2]?.channel).toBe("unknown");
    expect(recovered.turns[1]?.channel).toBe("dictation");
  });

  it("computes counts strictly from D1 content and excludes deleted writing/notes and addressed notes", async () => {
    // Unavailable content -> null counts
    expect(
      computePaperSnapshotCounts({
        contractVersion: 6,
        paperId: PAPER_ID,
        userId: OWNER_ID,
        status: "unavailable",
        source: { kind: "unavailable", docVersion: null, updatedAt: null, updatedBy: null },
        title: null,
        sections: [],
      }),
    ).toEqual({ sentences: null, openNotes: null, emptySectionIds: null });

    // Confirmed not_started -> zeros and empty array
    expect(
      computePaperSnapshotCounts({
        contractVersion: 6,
        paperId: PAPER_ID,
        userId: OWNER_ID,
        status: "not_started",
        source: { kind: "not_started", docVersion: null, updatedAt: null, updatedBy: null },
        title: null,
        sections: [],
      }),
    ).toEqual({ sentences: 0, openNotes: 0, emptySectionIds: [] });

    // Skeleton with deleted section, cleared section, addressed notes, null-id sentences/notes,
    // plus newer legacy rows that MUST NOT affect content or counts
    const rawSkeleton = {
      v: 1,
      paperId: PAPER_ID,
      version: 9,
      title: "Clean Paper",
      updatedAt: "2026-12-10T10:00:00.000Z",
      updatedBy: "student",
      sections: [
        {
          id: "intro",
          title: "Introduction",
          role: "intro",
          order: 0,
          status: "confirmed",
          sentences: [
            { id: null, text: "Sentence without id.", order: 0 },
            { id: "s-2", text: "   ", order: 1 },
          ],
          notes: [
            { id: "n-done", text: "Done note", addressed: true },
            { id: null, text: "Open note without id", addressed: false },
          ],
        },
        {
          id: "body1",
          title: "Body 1",
          role: "body",
          order: 1,
          status: "open",
          sentences: [],
          notes: [
            { id: "n-open", text: "Notes alone are not drafted sentences", addressed: false },
          ],
        },
      ],
    };

    const mock = createMockSupabase({
      papers: ownedPaperResolver(),
      paper_autosaves: autosaveResolver([
        { field_key: "shared_document", draft_text: JSON.stringify(rawSkeleton), updated_at: "2026-12-10T10:00:00.000Z" },
        {
          field_key: "loop_session",
          draft_text: JSON.stringify({
            sections: [
              { key: "intro", title: "Introduction", [LEGACY_ROLE_KEY]: "intro", ideas: ["Deleted legacy idea"] },
              { key: "deleted_sec", title: "Deleted", [LEGACY_ROLE_KEY]: "body", ideas: ["Ghost idea"] },
            ],
          }),
          updated_at: "2026-12-15T10:00:00.000Z",
        },
        {
          field_key: "draft:body1",
          draft_text: "Stale legacy body1 draft that must not count.",
          updated_at: "2026-12-15T10:00:00.000Z",
        },
        {
          field_key: "draft:deleted_sec",
          draft_text: "Deleted section draft that must not return.",
          updated_at: "2026-12-15T10:00:00.000Z",
        },
        {
          field_key: "draft:body1:wip",
          draft_text: "Scratch wip ignored.",
          updated_at: "2026-12-15T10:00:00.000Z",
        },
      ]),
      paper_draft_sentences: {
        data: [
          { section_key: "body2", sentence_id: "old-1", position: 0, sentence_text: "Old table sentence." },
        ],
        error: null,
      },
      assignments: { data: null, error: null },
      assignment_files: { data: [], error: null },
    });

    const result = await loadPaperSnapshotD2(mock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
    });

    expect(result.found).toBe(true);
    if (!result.found) return;
    const snap = result.snapshot;

    expect(snap.status).toBe("ok");
    expect(snap.source.kind).toBe("skeleton");
    expect(snap.sections.map((s) => s.id)).toEqual(["intro", "body1"]);
    expect(snap.counts).toEqual({
      sentences: 1,
      openNotes: 2,
      emptySectionIds: ["body1"],
    });
    // Skeleton paper: legacy block is explicitly not applicable and stale legacy rows are never read
    expect(snap.legacy).toEqual({
      status: "not_applicable",
      usedFallback: false,
      hasLoopSession: null,
      legacyDraftSectionIds: null,
    });
    expect(result.diagnostics).toEqual({
      sharedDocumentPresent: true,
      revisionsPresent: null,
      hasLoopSession: null,
      legacyDraftSectionIds: null,
      verificationStatus: "not_applicable",
    });
    expect(mock.queries.map((q) => q.table)).not.toContain("paper_draft_sentences");
  });

  it("enforces D1 legacy verification rules for verified legacy, uncertain history, and revisions", async () => {
    const loopSession = {
      sections: [
        {
          key: "intro",
          title: "Introduction",
          [LEGACY_ROLE_KEY]: "intro",
          ideas: ["Legacy opening idea"],
        },
        {
          key: "body1",
          title: "Body 1",
          [LEGACY_ROLE_KEY]: "body",
          lockedNotes: ["Legacy locked note"],
        },
      ],
    };

    const makeLegacyMock = (withRevisions: boolean) =>
      createMockSupabase({
        papers: ownedPaperResolver(),
        paper_autosaves: autosaveResolver([
          ...(withRevisions
            ? [{ field_key: "shared_document:revisions", draft_text: JSON.stringify([{ version: 1 }]) }]
            : []),
          { field_key: "loop_session", draft_text: JSON.stringify(loopSession), updated_at: "2026-12-01T10:00:00.000Z" },
          { field_key: "draft:intro", draft_text: "First legacy sentence. Second legacy sentence.", updated_at: "2026-12-02T10:00:00.000Z" },
        ]),
        paper_draft_sentences: { data: [], error: null },
        assignments: { data: null, error: null },
        assignment_files: { data: [], error: null },
      });

    // Default unverified legacy -> unavailable content, null counts, no legacy academic info in snapshot;
    // verification diagnostics are preserved separately outside snapshot.
    const unverifiedRes = await loadPaperSnapshotD2(makeLegacyMock(false).supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      verifyLegacy: UNVERIFIED_LEGACY,
    });
    expect(unverifiedRes.found).toBe(true);
    if (!unverifiedRes.found) return;
    expect(unverifiedRes.snapshot.status).toBe("unavailable");
    expect(unverifiedRes.snapshot.source.kind).toBe("unavailable");
    expect(unverifiedRes.snapshot.sections).toEqual([]);
    expect(unverifiedRes.snapshot.counts).toEqual({
      sentences: null,
      openNotes: null,
      emptySectionIds: null,
    });
    expect(unverifiedRes.snapshot.legacy).toEqual({
      status: "unavailable",
      usedFallback: false,
      hasLoopSession: null,
      legacyDraftSectionIds: null,
    });
    expect(unverifiedRes.diagnostics).toEqual({
      sharedDocumentPresent: false,
      revisionsPresent: false,
      hasLoopSession: true,
      legacyDraftSectionIds: ["intro"],
      verificationStatus: "unverified",
    });

    // Verified legacy without revisions -> legacy_fallback, usedFallback true, counts from D1 sections
    const verifyOk: LegacyVerification = () => "verified";
    const verifiedRes = await loadPaperSnapshotD2(makeLegacyMock(false).supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      verifyLegacy: verifyOk,
    });
    expect(verifiedRes.found).toBe(true);
    if (!verifiedRes.found) return;
    expect(verifiedRes.snapshot.status).toBe("ok");
    expect(verifiedRes.snapshot.source.kind).toBe("legacy_fallback");
    expect(verifiedRes.snapshot.counts).toEqual({
      sentences: 2,
      openNotes: 2,
      emptySectionIds: ["body1"],
    });
    expect(verifiedRes.snapshot.legacy).toEqual({
      status: "ok",
      usedFallback: true,
      hasLoopSession: true,
      legacyDraftSectionIds: ["intro"],
    });
    expect(verifiedRes.diagnostics).toEqual({
      sharedDocumentPresent: false,
      revisionsPresent: false,
      hasLoopSession: true,
      legacyDraftSectionIds: ["intro"],
      verificationStatus: "verified_fallback",
    });

    // Revisions present blocks fallback even when verifyLegacy returns verified;
    // legacy block is explicitly not applicable and diagnostics record revisions separately.
    const withRevRes = await loadPaperSnapshotD2(makeLegacyMock(true).supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      verifyLegacy: verifyOk,
    });
    expect(withRevRes.found).toBe(true);
    if (!withRevRes.found) return;
    expect(withRevRes.snapshot.status).toBe("unavailable");
    expect(withRevRes.snapshot.counts).toEqual({
      sentences: null,
      openNotes: null,
      emptySectionIds: null,
    });
    expect(withRevRes.snapshot.legacy).toEqual({
      status: "not_applicable",
      usedFallback: false,
      hasLoopSession: null,
      legacyDraftSectionIds: null,
    });
    expect(withRevRes.diagnostics).toEqual({
      sharedDocumentPresent: false,
      revisionsPresent: true,
      hasLoopSession: true,
      legacyDraftSectionIds: ["intro"],
      verificationStatus: "blocked_by_revisions",
    });
  });

  it("isolates every single DB query failure across assignment, files, readings, conversation, skeleton, and legacy", async () => {
    const validSkeleton = JSON.stringify(makeValidSkeleton());
    const validConv = JSON.stringify({
      v: 1,
      updatedAt: "2026-12-14T16:00:00.000Z",
      turns: [{ id: "t-1", who: "student", text: "Hello Pau", channel: "voice", at: "2026-12-14T16:00:00.000Z" }],
    });
    const validCtx = JSON.stringify({
      v: 1,
      readings: [{ title: "Reading A", text: "Body A", at: 1 }],
    });
    const fullReqs = makeFullRequirements();
    const baseAutosaves: AutosaveRowFixture[] = [
      { field_key: "shared_document", draft_text: validSkeleton },
      { field_key: "conversation_memory", draft_text: validConv },
      { field_key: "paper_context", draft_text: validCtx },
    ];

    // 1. Assignment row query fails -> paper, conversation, assignment files, and readings remain readable
    const asgFail = await loadPaperSnapshotD2(
      createMockSupabase({
        papers: ownedPaperResolver(),
        paper_autosaves: autosaveResolver(baseAutosaves),
        paper_draft_sentences: { data: [], error: null },
        assignments: { data: null, error: { message: "assignments down" } },
        assignment_files: {
          data: [{ kind: "file", filename: "prompt.pdf", mime: "application/pdf" }],
          error: null,
        },
      }).supabase,
      { paperId: PAPER_ID, userId: OWNER_ID },
    );
    expect(asgFail.found).toBe(true);
    if (!asgFail.found) return;
    expect(asgFail.snapshot.status).toBe("ok");
    expect(asgFail.snapshot.counts).toEqual({ sentences: 2, openNotes: 2, emptySectionIds: ["body1"] });
    expect(asgFail.snapshot.conversation.status).toBe("ok");
    expect(asgFail.snapshot.conversation.turns).toHaveLength(1);
    expect(asgFail.snapshot.assignment.status).toBe("partial");
    expect(asgFail.snapshot.assignment.rawText).toBeNull();
    expect(asgFail.snapshot.assignment.requirements).toBeNull();
    expect(asgFail.snapshot.assignment.files).toEqual([{ filename: "prompt.pdf", mime: "application/pdf" }]);
    expect(asgFail.snapshot.assignment.readings).toEqual([{ title: "Reading A", text: "Body A" }]);
    expect(asgFail.snapshot.assignment.components.files).toBe("ok");
    expect(asgFail.snapshot.assignment.components.readings).toBe("ok");
    expect(asgFail.snapshot.assignment.components.rawText).toBe("unavailable");

    // 1b. Assignment row query fails with no readable files or readings -> assignment status is unavailable
    const asgFailNoOther = buildD2AssignmentSnapshot({
      assignmentRead: { ok: false },
      filesRead: { ok: true, value: [] },
      paperContextRead: { ok: true, value: null },
    });
    expect(asgFailNoOther.status).toBe("unavailable");

    // 2. Assignment files query fails -> paper, conversation, assignment text/requirements/readings remain readable
    const filesFail = await loadPaperSnapshotD2(
      createMockSupabase({
        papers: ownedPaperResolver(),
        paper_autosaves: autosaveResolver(baseAutosaves),
        paper_draft_sentences: { data: [], error: null },
        assignments: { data: { raw_text: "Prompt text", requirements: fullReqs }, error: null },
        assignment_files: () => {
          throw new Error("files timeout");
        },
      }).supabase,
      { paperId: PAPER_ID, userId: OWNER_ID },
    );
    expect(filesFail.found).toBe(true);
    if (!filesFail.found) return;
    expect(filesFail.snapshot.status).toBe("ok");
    expect(filesFail.snapshot.conversation.status).toBe("ok");
    expect(filesFail.snapshot.assignment.status).toBe("partial");
    expect(filesFail.snapshot.assignment.rawText).toBe("Prompt text");
    expect(filesFail.snapshot.assignment.requirements).toEqual(fullReqs);
    expect(filesFail.snapshot.assignment.rubric).toHaveLength(3);
    expect(filesFail.snapshot.assignment.readings).toEqual([{ title: "Reading A", text: "Body A" }]);
    expect(filesFail.snapshot.assignment.files).toEqual([]);
    expect(filesFail.snapshot.assignment.limitations).toEqual([
      { component: "files", reason: "query_failed" },
    ]);

    // 3. Conversation query fails -> paper and assignment remain readable; conversation is unavailable
    const convFail = await loadPaperSnapshotD2(
      createMockSupabase({
        papers: ownedPaperResolver(),
        paper_autosaves: autosaveResolver(baseAutosaves, {
          errorByKey: { conversation_memory: { message: "conv timeout" } },
        }),
        paper_draft_sentences: { data: [], error: null },
        assignments: { data: { raw_text: "Prompt text", requirements: fullReqs }, error: null },
        assignment_files: { data: [], error: null },
      }).supabase,
      { paperId: PAPER_ID, userId: OWNER_ID },
    );
    expect(convFail.found).toBe(true);
    if (!convFail.found) return;
    expect(convFail.snapshot.status).toBe("ok");
    expect(convFail.snapshot.assignment.status).toBe("ok");
    expect(convFail.snapshot.conversation).toEqual({
      status: "unavailable",
      turns: [],
      excludedMalformedCount: null,
      limitations: [{ reason: "query_failed" }],
    });

    // 4. Skeleton query fails -> paper unavailable & counts null, while assignment and conversation stay readable
    const skelFail = await loadPaperSnapshotD2(
      createMockSupabase({
        papers: ownedPaperResolver(),
        paper_autosaves: autosaveResolver(baseAutosaves, {
          errorByKey: { shared_document: { message: "skeleton read error" } },
        }),
        paper_draft_sentences: { data: [], error: null },
        assignments: { data: { raw_text: "Prompt text", requirements: fullReqs }, error: null },
        assignment_files: {
          data: [{ kind: "file", filename: "prompt.pdf", mime: "application/pdf" }],
          error: null,
        },
      }).supabase,
      { paperId: PAPER_ID, userId: OWNER_ID },
    );
    expect(skelFail.found).toBe(true);
    if (!skelFail.found) return;
    expect(skelFail.snapshot.status).toBe("unavailable");
    expect(skelFail.snapshot.source.kind).toBe("unavailable");
    expect(skelFail.snapshot.sections).toEqual([]);
    expect(skelFail.snapshot.counts).toEqual({
      sentences: null,
      openNotes: null,
      emptySectionIds: null,
    });
    expect(skelFail.snapshot.assignment.status).toBe("ok");
    expect(skelFail.snapshot.assignment.rawText).toBe("Prompt text");
    expect(skelFail.snapshot.conversation.status).toBe("ok");
    expect(skelFail.snapshot.conversation.turns).toHaveLength(1);
    expect(skelFail.snapshot.legacy).toEqual({
      status: "unavailable",
      usedFallback: false,
      hasLoopSession: null,
      legacyDraftSectionIds: null,
    });

    // 5. Valid Skeleton skips legacy queries completely so legacy failures never affect a Skeleton paper
    const legacySkippedMock = createMockSupabase({
      papers: ownedPaperResolver(),
      paper_autosaves: autosaveResolver(baseAutosaves, {
        throwByKey: { loop_session: new Error("must not query loop_session on Skeleton paper") },
        draftsThrow: new Error("must not query draft:% on Skeleton paper"),
      }),
      paper_draft_sentences: () => {
        throw new Error("must not query paper_draft_sentences on Skeleton paper");
      },
      assignments: { data: { raw_text: "Prompt text", requirements: fullReqs }, error: null },
      assignment_files: { data: [], error: null },
    });
    const legacySkipped = await loadPaperSnapshotD2(legacySkippedMock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
    });
    expect(legacySkipped.found).toBe(true);
    if (!legacySkipped.found) return;
    expect(legacySkipped.snapshot.status).toBe("ok");
    expect(legacySkipped.snapshot.source.kind).toBe("skeleton");
    expect(legacySkipped.snapshot.counts).toEqual({
      sentences: 2,
      openNotes: 2,
      emptySectionIds: ["body1"],
    });
    expect(legacySkipped.snapshot.assignment.status).toBe("ok");
    expect(legacySkipped.snapshot.conversation.status).toBe("ok");
    expect(legacySkipped.snapshot.legacy).toEqual({
      status: "not_applicable",
      usedFallback: false,
      hasLoopSession: null,
      legacyDraftSectionIds: null,
    });

    // 5b. Malformed Skeleton row also marks legacy not_applicable and skips legacy queries
    const malformedSkelRes = await loadPaperSnapshotD2(
      createMockSupabase({
        papers: ownedPaperResolver(),
        paper_autosaves: autosaveResolver(
          [
            { field_key: "shared_document", draft_text: "{broken-skeleton" },
            { field_key: "conversation_memory", draft_text: validConv },
            { field_key: "paper_context", draft_text: validCtx },
          ],
          {
            throwByKey: { loop_session: new Error("must not query loop_session when Skeleton row exists") },
            draftsThrow: new Error("must not query draft:% when Skeleton row exists"),
          },
        ),
        paper_draft_sentences: () => {
          throw new Error("must not query paper_draft_sentences when Skeleton row exists");
        },
        assignments: { data: { raw_text: "Prompt text", requirements: fullReqs }, error: null },
        assignment_files: { data: [], error: null },
      }).supabase,
      { paperId: PAPER_ID, userId: OWNER_ID },
    );
    expect(malformedSkelRes.found).toBe(true);
    if (!malformedSkelRes.found) return;
    expect(malformedSkelRes.snapshot.status).toBe("unavailable");
    expect(malformedSkelRes.snapshot.legacy).toEqual({
      status: "not_applicable",
      usedFallback: false,
      hasLoopSession: null,
      legacyDraftSectionIds: null,
    });
    expect(malformedSkelRes.diagnostics.sharedDocumentPresent).toBe(true);

    // 6. Revisions query fails when Skeleton is absent -> paper content unavailable, assignment & conversation still ok
    const revFail = await loadPaperSnapshotD2(
      createMockSupabase({
        papers: ownedPaperResolver(),
        paper_autosaves: autosaveResolver(
          [
            { field_key: "conversation_memory", draft_text: validConv },
            { field_key: "paper_context", draft_text: validCtx },
            { field_key: "draft:intro", draft_text: "Legacy text" },
          ],
          { errorByKey: { "shared_document:revisions": { message: "revisions error" } } },
        ),
        paper_draft_sentences: { data: [], error: null },
        assignments: { data: { raw_text: "Prompt text", requirements: fullReqs }, error: null },
        assignment_files: { data: [], error: null },
      }).supabase,
      { paperId: PAPER_ID, userId: OWNER_ID, verifyLegacy: () => "verified" },
    );
    expect(revFail.found).toBe(true);
    if (!revFail.found) return;
    expect(revFail.snapshot.status).toBe("unavailable");
    expect(revFail.snapshot.counts).toEqual({
      sentences: null,
      openNotes: null,
      emptySectionIds: null,
    });
    expect(revFail.snapshot.legacy).toEqual({
      status: "unavailable",
      usedFallback: false,
      hasLoopSession: null,
      legacyDraftSectionIds: null,
    });
    expect(revFail.diagnostics.verificationStatus).toBe("read_failed");
    expect(revFail.snapshot.assignment.status).toBe("ok");
    expect(revFail.snapshot.conversation.status).toBe("ok");
  });

  it("produces identical deterministic output across repeated reads", async () => {
    const fullReqs = makeFullRequirements();
    const rawConv = {
      v: 1,
      updatedAt: "2026-12-14T16:00:00.000Z",
      turns: [
        { who: "student", text: "Repeated read check", channel: "typed" },
        { id: "t-2", who: "pau", text: "Stable output.", channel: "voice", at: "2026-12-14T16:01:00.000Z" },
      ],
    };

    const makeMock = () =>
      createMockSupabase({
        papers: ownedPaperResolver(),
        paper_autosaves: autosaveResolver([
          { field_key: "conversation_memory", draft_text: JSON.stringify(rawConv) },
          { field_key: "draft:z_sec", draft_text: "Legacy z." },
          { field_key: "draft:a_sec", draft_text: "Legacy a." },
        ]),
        paper_draft_sentences: { data: [], error: null },
        assignments: { data: { raw_text: "Prompt", requirements: fullReqs }, error: null },
        assignment_files: {
          data: [{ kind: "file", filename: "a.pdf", mime: "application/pdf" }],
          error: null,
        },
      });

    const verifyOk: LegacyVerification = () => "verified";
    const first = await loadPaperSnapshotD2(makeMock().supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      verifyLegacy: verifyOk,
    });
    const second = await loadPaperSnapshotD2(makeMock().supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      verifyLegacy: verifyOk,
    });

    expect(first).toEqual(second);
    expect(first.found).toBe(true);
    if (first.found) {
      expect(first.snapshot.legacy).toEqual({
        status: "ok",
        usedFallback: true,
        hasLoopSession: false,
        legacyDraftSectionIds: ["a_sec", "z_sec"],
      });
    }
  });

  it("blocks cross-user access and unreadable ownership without querying any protected table", async () => {
    const wrongUserMock = createMockSupabase({
      papers: ownedPaperResolver(PAPER_ID, OWNER_ID),
      paper_autosaves: () => {
        throw new Error("must not query paper_autosaves for non-owner");
      },
      assignments: () => {
        throw new Error("must not query assignments for non-owner");
      },
      assignment_files: () => {
        throw new Error("must not query assignment_files for non-owner");
      },
      paper_draft_sentences: () => {
        throw new Error("must not query paper_draft_sentences for non-owner");
      },
    });

    const wrongUserRes = await loadPaperSnapshotD2(wrongUserMock.supabase, {
      paperId: PAPER_ID,
      userId: OTHER_USER_ID,
    });
    expect(wrongUserRes).toEqual({ found: false, reason: "not_found" });
    expect(wrongUserMock.queries.map((q) => q.table)).toEqual(["papers"]);
    expect(wrongUserMock.writeCalls).toEqual([]);

    const ownerErrMock = createMockSupabase({
      papers: { data: null, error: { message: "papers table unreachable" } },
      paper_autosaves: () => {
        throw new Error("must not query paper_autosaves when ownership fails");
      },
      assignments: () => {
        throw new Error("must not query assignments when ownership fails");
      },
    });

    const ownerErrRes = await loadPaperSnapshotD2(ownerErrMock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
    });
    expect(ownerErrRes).toEqual({ found: false, reason: "unavailable" });
    expect(ownerErrMock.queries.map((q) => q.table)).toEqual(["papers"]);
    expect(ownerErrMock.writeCalls).toEqual([]);

    const ownerThrowMock = createMockSupabase({
      papers: () => {
        throw new Error("network reset");
      },
    });
    const ownerThrowRes = await loadPaperSnapshotD2(ownerThrowMock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
    });
    expect(ownerThrowRes).toEqual({ found: false, reason: "unavailable" });
    expect(ownerThrowMock.queries.map((q) => q.table)).toEqual(["papers"]);
  });

  it("reports legacy builder statuses honestly for Skeleton, not_started, and partial fallback reads", () => {
    const skeletonContent = {
      status: "ok" as const,
      source: {
        [LEGACY_ROLE_KEY]: "skeleton",
        docVersion: 2,
        updatedAt: "2026-12-14T10:00:00.000Z",
        updatedBy: "student" as const,
      } as Parameters<typeof buildD2LegacySnapshot>[0]["content"]["source"],
    };

    expect(
      buildD2LegacySnapshot({
        content: skeletonContent,
        loopSessionRead: { ok: true, value: { field_key: "loop_session", draft_text: "{}" } },
        draftRowsRead: { ok: true, value: [{ field_key: "draft:intro", draft_text: "Old" }] },
        sentenceTableRead: { ok: true, value: [] },
      }),
    ).toEqual({
      status: "not_applicable",
      usedFallback: false,
      hasLoopSession: null,
      legacyDraftSectionIds: null,
    });

    const notStartedContent = {
      status: "not_started" as const,
      source: {
        [LEGACY_ROLE_KEY]: "not_started",
        docVersion: null,
        updatedAt: null,
        updatedBy: null,
      } as Parameters<typeof buildD2LegacySnapshot>[0]["content"]["source"],
    };
    expect(buildD2LegacySnapshot({ content: notStartedContent })).toEqual({
      status: "not_started",
      usedFallback: false,
      hasLoopSession: false,
      legacyDraftSectionIds: [],
    });

    const fallbackContent = {
      status: "ok" as const,
      source: {
        [LEGACY_ROLE_KEY]: "legacy_fallback",
        docVersion: null,
        updatedAt: "2026-12-02T10:00:00.000Z",
        updatedBy: "legacy" as const,
      } as Parameters<typeof buildD2LegacySnapshot>[0]["content"]["source"],
    };

    const loopOnlyFailed = buildD2LegacySnapshot({
      content: fallbackContent,
      loopSessionRead: { ok: false },
      draftRowsRead: { ok: true, value: [{ field_key: "draft:intro", draft_text: "Old" }] },
      sentenceTableRead: { ok: true, value: [] },
    });
    expect(loopOnlyFailed).toEqual({
      status: "partial",
      usedFallback: true,
      hasLoopSession: null,
      legacyDraftSectionIds: ["intro"],
    });

    const sentencesOnlyFailed = buildD2LegacySnapshot({
      content: fallbackContent,
      loopSessionRead: { ok: true, value: null },
      draftRowsRead: { ok: true, value: [{ field_key: "draft:intro", draft_text: "Old" }] },
      sentenceTableRead: { ok: false },
    });
    expect(sentencesOnlyFailed).toEqual({
      status: "partial",
      usedFallback: true,
      hasLoopSession: false,
      legacyDraftSectionIds: null,
    });

    const bothFailed = buildD2LegacySnapshot({
      content: fallbackContent,
      loopSessionRead: { ok: false },
      draftRowsRead: { ok: false },
      sentenceTableRead: { ok: false },
    });
    expect(bothFailed).toEqual({
      status: "unavailable",
      usedFallback: true,
      hasLoopSession: null,
      legacyDraftSectionIds: null,
    });
  });

  it("regression: both D1 and D2 readers emit the shared canonical contract version across all paths", async () => {
    expect(PAPER_SNAPSHOT_CONTRACT_VERSION).toBe(6);

    const validSkeleton = JSON.stringify(makeValidSkeleton());

    // Skeleton path on both D1 and D2
    const d1Skel = await loadPaperSnapshotContent(
      createMockSupabase({
        papers: ownedPaperResolver(),
        paper_autosaves: {
          data: [{ field_key: "shared_document", draft_text: validSkeleton }],
          error: null,
        },
      }).supabase,
      { paperId: PAPER_ID, userId: OWNER_ID },
    );
    expect(d1Skel.found).toBe(true);
    if (d1Skel.found) {
      expect(d1Skel.snapshot.contractVersion).toBe(PAPER_SNAPSHOT_CONTRACT_VERSION);
    }

    const d2Skel = await loadPaperSnapshotD2(
      createMockSupabase({
        papers: ownedPaperResolver(),
        paper_autosaves: autosaveResolver([
          { field_key: "shared_document", draft_text: validSkeleton },
        ]),
        assignments: { data: null, error: null },
        assignment_files: { data: [], error: null },
      }).supabase,
      { paperId: PAPER_ID, userId: OWNER_ID },
    );
    expect(d2Skel.found).toBe(true);
    if (d2Skel.found) {
      expect(d2Skel.snapshot.contractVersion).toBe(PAPER_SNAPSHOT_CONTRACT_VERSION);
    }

    // D2 internal unavailable-content path when shared_document query fails
    const d2SharedErr = await loadPaperSnapshotD2(
      createMockSupabase({
        papers: ownedPaperResolver(),
        paper_autosaves: autosaveResolver([], {
          errorByKey: { shared_document: { message: "shared_document failure" } },
        }),
        assignments: { data: null, error: null },
        assignment_files: { data: [], error: null },
      }).supabase,
      { paperId: PAPER_ID, userId: OWNER_ID },
    );
    expect(d2SharedErr.found).toBe(true);
    if (d2SharedErr.found) {
      expect(d2SharedErr.snapshot.status).toBe("unavailable");
      expect(d2SharedErr.snapshot.contractVersion).toBe(PAPER_SNAPSHOT_CONTRACT_VERSION);
    }

    // D2 internal unavailable-content path when legacy read fails
    const d2LegacyErr = await loadPaperSnapshotD2(
      createMockSupabase({
        papers: ownedPaperResolver(),
        paper_autosaves: autosaveResolver([], {
          draftsError: { message: "legacy drafts failure" },
        }),
        paper_draft_sentences: { data: [], error: null },
        assignments: { data: null, error: null },
        assignment_files: { data: [], error: null },
      }).supabase,
      { paperId: PAPER_ID, userId: OWNER_ID },
    );
    expect(d2LegacyErr.found).toBe(true);
    if (d2LegacyErr.found) {
      expect(d2LegacyErr.snapshot.status).toBe("unavailable");
      expect(d2LegacyErr.snapshot.contractVersion).toBe(PAPER_SNAPSHOT_CONTRACT_VERSION);
    }
  });

  it("regression: assignment_files row type skips paste and link rows and reports damaged file uploads", async () => {
    // End-to-end check: D2 selects the row-type column and skips paste/link rows with zero limitations.
    const pasteAndLinkMock = createMockSupabase({
      papers: ownedPaperResolver(),
      paper_autosaves: autosaveResolver([
        { field_key: "shared_document", draft_text: JSON.stringify(makeValidSkeleton()) },
      ]),
      assignments: { data: { raw_text: "Prompt text", requirements: {} }, error: null },
      assignment_files: {
        data: [
          { kind: "paste", filename: null, mime: null },
          { kind: "link", filename: null, mime: null },
        ],
        error: null,
      },
    });
    const pasteAndLinkRes = await loadPaperSnapshotD2(pasteAndLinkMock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
    });
    expect(pasteAndLinkRes.found).toBe(true);
    if (!pasteAndLinkRes.found) return;

    const filesQuery = pasteAndLinkMock.queries.filter((q) => q.table === "assignment_files")[0];
    expect(filesQuery?.selectColumns).toBe("kind, filename, mime");
    expect(pasteAndLinkRes.snapshot.assignment.status).toBe("ok");
    expect(pasteAndLinkRes.snapshot.assignment.files).toEqual([]);
    expect(pasteAndLinkRes.snapshot.assignment.components.files).toBe("empty");
    expect(pasteAndLinkRes.snapshot.assignment.limitations).toEqual([]);

    // Confirmed file uploads with valid filenames and missing/blank mime stay valid with mime null;
    // confirmed uploads missing a filename produce partial status and excludedCount.
    const damagedWithValid = buildD2AssignmentSnapshot({
      assignmentRead: { ok: true, value: { raw_text: "Prompt", requirements: {} } },
      filesRead: {
        ok: true,
        value: [
          { kind: "paste", filename: null, mime: null },
          { kind: "file", filename: "Valid.pdf", mime: "application/pdf" },
          { kind: "link", filename: null, mime: null },
          { kind: "file", filename: null, mime: null },
          { kind: "file", filename: undefined, mime: "application/pdf" },
          { kind: "file", filename: "   ", mime: "application/pdf" },
          { kind: "file", filename: "NoMime.pdf", mime: null },
          { kind: "file", filename: "OmittedMime.docx" },
          { kind: "file", filename: "BlankMime.pdf", mime: "  " },
        ],
      },
      paperContextRead: { ok: true, value: null },
    });
    expect(damagedWithValid.status).toBe("partial");
    expect(damagedWithValid.files).toEqual([
      { filename: "Valid.pdf", mime: "application/pdf" },
      { filename: "NoMime.pdf", mime: null },
      { filename: "OmittedMime.docx", mime: null },
      { filename: "BlankMime.pdf", mime: null },
    ]);
    expect(damagedWithValid.components.files).toBe("partial");
    expect(damagedWithValid.limitations).toEqual([
      { component: "files", reason: "malformed", excludedCount: 3 },
    ]);

    // Damaged file uploads alone (null, undefined, blank filename) with zero valid files -> unavailable (never empty).
    const damagedOnly = buildD2AssignmentSnapshot({
      assignmentRead: { ok: true, value: { raw_text: "", requirements: {} } },
      filesRead: {
        ok: true,
        value: [
          { kind: "paste", filename: null, mime: null },
          { kind: "file", filename: null, mime: null },
          { kind: "file", filename: undefined, mime: "application/pdf" },
          { kind: "file", filename: "   ", mime: "text/plain" },
        ],
      },
      paperContextRead: { ok: true, value: null },
    });
    expect(damagedOnly.status).toBe("unavailable");
    expect(damagedOnly.files).toEqual([]);
    expect(damagedOnly.components.files).toBe("unavailable");
    expect(damagedOnly.limitations).toEqual([
      { component: "files", reason: "malformed", excludedCount: 3 },
    ]);

    // Missing or unrecognized row type is counted as malformed rather than silently skipped.
    const badRowTypes = buildD2AssignmentSnapshot({
      assignmentRead: { ok: true, value: { raw_text: "Prompt", requirements: {} } },
      filesRead: {
        ok: true,
        value: [
          { kind: "file", filename: "Keep.pdf", mime: "application/pdf" },
          { filename: "Omitted.pdf", mime: "application/pdf" },
          { kind: null, filename: "NullType.pdf", mime: "application/pdf" },
          { kind: "other", filename: "Unknown.pdf", mime: "application/pdf" },
          { kind: 7, filename: "Numeric.pdf", mime: "application/pdf" },
        ],
      },
      paperContextRead: { ok: true, value: null },
    });
    expect(badRowTypes.status).toBe("partial");
    expect(badRowTypes.files).toEqual([{ filename: "Keep.pdf", mime: "application/pdf" }]);
    expect(badRowTypes.components.files).toBe("partial");
    expect(badRowTypes.limitations).toEqual([
      { component: "files", reason: "malformed", excludedCount: 4 },
    ]);

    // Unrecognized row type alone with no valid files -> unavailable, never silently dropped.
    const badRowTypeOnly = buildD2AssignmentSnapshot({
      assignmentRead: { ok: true, value: { raw_text: "", requirements: {} } },
      filesRead: {
        ok: true,
        value: [{ kind: "mystery", filename: "Mystery.pdf", mime: "application/pdf" }],
      },
      paperContextRead: { ok: true, value: null },
    });
    expect(badRowTypeOnly.status).toBe("unavailable");
    expect(badRowTypeOnly.files).toEqual([]);
    expect(badRowTypeOnly.components.files).toBe("unavailable");
    expect(badRowTypeOnly.limitations).toEqual([
      { component: "files", reason: "malformed", excludedCount: 1 },
    ]);
  });

  it("regression: assignment_files preserves valid filenames with nullable mime without inferring mime from extension", () => {
    // Missing, null, empty, and blank mime on valid file rows keep original order, verbatim filenames,
    // mime: null (never inferred from .pdf or .docx), status ok, and zero limitations.
    const nullableMimeFiles = buildD2AssignmentSnapshot({
      assignmentRead: { ok: true, value: { raw_text: "", requirements: {} } },
      filesRead: {
        ok: true,
        value: [
          { kind: "paste", filename: null, mime: null },
          { kind: "file", filename: "  Syllabus Final.pdf  ", mime: null },
          { kind: "file", filename: "Rubric.docx" },
          { kind: "link", filename: null, mime: null },
          { kind: "file", filename: "Prompt.pdf", mime: "" },
          { kind: "file", filename: "Notes.docx", mime: "   " },
          { kind: "file", filename: "Verified.pdf", mime: "application/pdf" },
        ],
      },
      paperContextRead: { ok: true, value: null },
    });

    expect(nullableMimeFiles.status).toBe("ok");
    expect(nullableMimeFiles.components.files).toBe("ok");
    expect(nullableMimeFiles.limitations).toEqual([]);
    expect(nullableMimeFiles.files).toEqual([
      { filename: "  Syllabus Final.pdf  ", mime: null },
      { filename: "Rubric.docx", mime: null },
      { filename: "Prompt.pdf", mime: null },
      { filename: "Notes.docx", mime: null },
      { filename: "Verified.pdf", mime: "application/pdf" },
    ]);

    // Wrong-typed mime or filename and non-record rows still report limitations.
    const wrongTypedRows = buildD2AssignmentSnapshot({
      assignmentRead: { ok: true, value: { raw_text: "Prompt", requirements: {} } },
      filesRead: {
        ok: true,
        value: [
          { kind: "file", filename: "KeepNoMime.pdf", mime: null },
          { kind: "file", filename: "NumericMime.docx", mime: 404 },
          { kind: "file", filename: 123, mime: null },
          "not-a-record" as unknown as { kind?: unknown; filename?: unknown; mime?: unknown },
        ],
      },
      paperContextRead: { ok: true, value: null },
    });

    expect(wrongTypedRows.status).toBe("partial");
    expect(wrongTypedRows.components.files).toBe("partial");
    expect(wrongTypedRows.files).toEqual([{ filename: "KeepNoMime.pdf", mime: null }]);
    expect(wrongTypedRows.limitations).toEqual([
      { component: "files", reason: "malformed", excludedCount: 3 },
    ]);
  });

  it("regression: genuinely unstarted paper stays not_started once legacy records are confirmed absent", async () => {
    const verifySpy = vi.fn<LegacyVerification>(() => "verified");
    const mock = createMockSupabase({
      papers: ownedPaperResolver(),
      paper_autosaves: autosaveResolver([
        { field_key: "draft:intro:wip", draft_text: "scratch wip" },
        { field_key: "draft:intro", draft_text: "   " },
      ]),
      paper_draft_sentences: { data: [], error: null },
      assignments: { data: null, error: null },
      assignment_files: { data: [], error: null },
    });

    const result = await loadPaperSnapshotD2(mock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      verifyLegacy: verifySpy,
    });

    expect(result.found).toBe(true);
    if (!result.found) return;

    expect(result.snapshot).toEqual({
      contractVersion: PAPER_SNAPSHOT_CONTRACT_VERSION,
      paperId: PAPER_ID,
      userId: OWNER_ID,
      status: "not_started",
      source: {
        [LEGACY_ROLE_KEY]: "not_started",
        docVersion: null,
        updatedAt: null,
        updatedBy: null,
      },
      title: null,
      sections: [],
      assignment: {
        status: "not_started",
        rawText: null,
        requirements: null,
        rubric: [],
        providedSources: [],
        requiredSources: null,
        files: [],
        readings: [],
        components: {
          rawText: "not_started",
          requirements: "not_started",
          rubric: "not_started",
          providedSources: "not_started",
          requiredSources: "not_started",
          files: "not_started",
          readings: "not_started",
        },
        limitations: [],
      },
      conversation: {
        status: "not_started",
        turns: [],
        excludedMalformedCount: 0,
        limitations: [],
      },
      counts: {
        sentences: 0,
        openNotes: 0,
        emptySectionIds: [],
      },
      legacy: {
        status: "not_started",
        usedFallback: false,
        hasLoopSession: false,
        legacyDraftSectionIds: [],
      },
    });
    expect(result.diagnostics).toEqual({
      sharedDocumentPresent: false,
      revisionsPresent: false,
      hasLoopSession: false,
      legacyDraftSectionIds: [],
      verificationStatus: "no_legacy_rows",
    });

    expect(verifySpy).not.toHaveBeenCalled();
    expect(mock.writeCalls).toEqual([]);
    const queriedTables = mock.queries.map((q) => q.table);
    expect(queriedTables).toContain("paper_draft_sentences");
    const autosaveKeys = mock.queries
      .filter((q) => q.table === "paper_autosaves")
      .map((q) => filterValue(q, "field_key", "eq") ?? filterValue(q, "field_key", "like"));
    expect(autosaveKeys).toContain("shared_document");
    expect(autosaveKeys).toContain("shared_document:revisions");
    expect(autosaveKeys).toContain("loop_session");
    expect(autosaveKeys).toContain("draft:%");

    // If a relevant legacy check fails on an otherwise empty paper, never report not_started.
    const failedCheckRes = await loadPaperSnapshotD2(
      createMockSupabase({
        papers: ownedPaperResolver(),
        paper_autosaves: autosaveResolver([]),
        paper_draft_sentences: { data: null, error: { message: "table unreachable" } },
        assignments: { data: null, error: null },
        assignment_files: { data: [], error: null },
      }).supabase,
      { paperId: PAPER_ID, userId: OWNER_ID },
    );
    expect(failedCheckRes.found).toBe(true);
    if (!failedCheckRes.found) return;
    expect(failedCheckRes.snapshot.contractVersion).toBe(PAPER_SNAPSHOT_CONTRACT_VERSION);
    expect(failedCheckRes.snapshot.status).toBe("unavailable");
    expect(failedCheckRes.snapshot.counts).toEqual({
      sentences: null,
      openNotes: null,
      emptySectionIds: null,
    });
    expect(failedCheckRes.snapshot.legacy).toEqual({
      status: "unavailable",
      usedFallback: false,
      hasLoopSession: null,
      legacyDraftSectionIds: null,
    });
    expect(failedCheckRes.diagnostics.verificationStatus).toBe("read_failed");
  });

  it("guard: D2 reader remains unwired across app, components, and lib", () => {
    const repoRoot = path.resolve(__dirname, "..", "..");
    const readerFile = path.resolve(
      repoRoot,
      "lib",
      "server",
      "papers",
      "paper-snapshot-d2.ts",
    );
    const dirsToScan = ["app", "components", "lib"].map((d) => path.join(repoRoot, d));
    const importers: string[] = [];

    for (const dir of dirsToScan) {
      for (const filePath of listFilesRecursive(dir)) {
        if (path.resolve(filePath) === readerFile) continue;
        const sourceText = fs.readFileSync(filePath, "utf8");
        if (sourceText.includes("paper-snapshot-d2")) {
          importers.push(path.relative(repoRoot, filePath));
        }
      }
    }

    expect(importers).toEqual([]);
  });
});
