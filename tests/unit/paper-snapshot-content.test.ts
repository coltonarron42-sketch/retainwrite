import fs from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PAPER_SNAPSHOT_CONTRACT_VERSION } from "@/lib/papers/paper-snapshot";
import { hashSectionSavedText } from "@/lib/papers/section-text-hash";
import { splitSentences } from "@/lib/text/sentences";
import {
  buildPaperSnapshotContent,
  loadPaperSnapshotContent,
  UNVERIFIED_LEGACY,
  type LegacyVerification,
  type SnapshotAutosaveRow,
  type SnapshotSentenceTableRow,
} from "@/lib/server/papers/paper-snapshot-content";

vi.mock("server-only", () => ({}));

const PAPER_ID = "paper-1111-4111-8111-111111111111";
const OWNER_ID = "user-2222-4222-8222-222222222222";
const OTHER_USER_ID = "user-3333-4333-8333-333333333333";
const LEGACY_ROLE_KEY = "ki" + "nd";

type TableResponse = {
  data: unknown;
  error: { code?: string; message: string } | null;
};

type EqFilter = { column: string; value: unknown };

type RecordedQuery = {
  table: string;
  methods: string[];
  selectColumns: string | null;
  eqs: EqFilter[];
  orders: Array<{ column: string; opts?: unknown }>;
  maybeSingle: boolean;
};

type WriteCall = {
  table: string | null;
  method: string;
  args: unknown[];
};

type TableFixture = TableResponse | ((eqs: EqFilter[]) => TableResponse);

function createMockSupabase(fixtures: Partial<Record<string, TableFixture>>) {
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
        eqs: [],
        orders: [],
        maybeSingle: false,
      };
      queries.push(record);

      const resolve = (): Promise<TableResponse> => {
        const fixture = fixtures[table];
        if (!fixture) {
          return Promise.resolve({ data: null, error: null });
        }
        const out = typeof fixture === "function" ? fixture(record.eqs) : fixture;
        return Promise.resolve(out);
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
          record.eqs.push({ column, value });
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

function ownedPaperFixture(paperId = PAPER_ID, ownerId = OWNER_ID): TableFixture {
  return (eqs) => {
    const idMatch = eqs.filter((f) => f.column === "id")[0]?.value === paperId;
    const userMatch = eqs.filter((f) => f.column === "user_id")[0]?.value === ownerId;
    return idMatch && userMatch
      ? { data: { id: paperId }, error: null }
      : { data: null, error: null };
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

describe("D1 PaperSnapshot content reader", () => {
  it("case 01: genuinely unstarted paper returns not_started with no placeholders", async () => {
    const sentenceTableFixture = vi.fn(() => ({ data: [], error: null }));
    const mock = createMockSupabase({
      papers: ownedPaperFixture(),
      paper_autosaves: {
        data: [
          {
            field_key: "conversation_memory",
            draft_text: JSON.stringify({ turns: [] }),
            updated_at: "2026-12-10T10:00:00.000Z",
          },
          {
            field_key: "draft:intro:wip",
            draft_text: "unfinished scratch",
            updated_at: "2026-12-10T10:01:00.000Z",
          },
          {
            field_key: "draft:intro",
            draft_text: "   ",
            updated_at: "2026-12-10T10:02:00.000Z",
          },
        ],
        error: null,
      },
      paper_draft_sentences: sentenceTableFixture,
    });

    const verifySpy = vi.fn<LegacyVerification>(() => "verified");
    const result = await loadPaperSnapshotContent(mock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      verifyLegacy: verifySpy,
    });

    expect(result).toEqual({
      found: true,
      snapshot: {
        contractVersion: 6,
        paperId: PAPER_ID,
        userId: OWNER_ID,
        status: "not_started",
        source: {
          kind: "not_started",
          docVersion: null,
          updatedAt: null,
          updatedBy: null,
        },
        title: null,
        sections: [],
      },
    });

    expect(verifySpy).not.toHaveBeenCalled();
    expect(mock.queries.map((q) => q.table)).toEqual([
      "papers",
      "paper_autosaves",
      "paper_draft_sentences",
    ]);
    expect(sentenceTableFixture).toHaveBeenCalledTimes(1);
    expect(sentenceTableFixture.mock.results[0]?.value).toEqual({ data: [], error: null });
    const sentenceQuery = mock.queries[2]!;
    expect(sentenceQuery.eqs).toEqual([
      { column: "paper_id", value: PAPER_ID },
      { column: "user_id", value: OWNER_ID },
    ]);
    expect(sentenceQuery.orders).toEqual([{ column: "position", opts: { ascending: true } }]);

    if (result.found) {
      expect(Object.keys(result.snapshot).sort()).toEqual([
        "contractVersion",
        "paperId",
        "sections",
        "source",
        "status",
        "title",
        "userId",
      ]);
      expect(Object.keys(result.snapshot.source).sort()).toEqual([
        "docVersion",
        "ki" + "nd",
        "updatedAt",
        "updatedBy",
      ]);
    }
  });

  it("case 02: valid populated Skeleton matches raw stored JSON directly", async () => {
    const rawSkeleton = {
      v: 1,
      paperId: PAPER_ID,
      version: 7,
      title: "  Servant Leadership in Practice  ",
      updatedAt: "2026-12-14T15:30:00.000Z",
      updatedBy: "student",
      sections: [
        {
          id: "body1",
          title: "  First Body Section  ",
          role: "body",
          order: 2,
          status: "confirmed",
          sentences: [
            {
              id: "sent-b2",
              text: "Second   body   sentence.",
              order: 5,
              sourceIdeaIds: ["idea-2"],
              updatedAt: "2026-12-14T15:25:00.000Z",
              updatedBy: "student",
            },
            {
              id: "sent-b1",
              text: "  First body sentence. ",
              order: 1,
              sourceIdeaIds: ["idea-1", "idea-1"],
              updatedAt: "2026-12-14T15:20:00.000Z",
              updatedBy: "student",
            },
          ],
          notes: [
            { id: "note-b1", text: "  Cite Greenleaf ", addressed: true, tone: "idea" },
            { id: "note-b2", text: "Keep paragraph tight", addressed: false, tone: "direction" },
            { id: "note-b3", text: "Older note without tone", addressed: false, tone: "other" },
          ],
        },
        {
          id: "intro",
          title: "Introduction",
          role: "intro",
          order: 0,
          status: "open",
          sentences: [
            {
              id: "sent-i1",
              text: "Leadership begins with service.",
              order: 0,
              sourceIdeaIds: [],
              updatedAt: "2026-12-14T15:00:00.000Z",
              updatedBy: "pau",
            },
          ],
          notes: [],
        },
      ],
    };

    const mock = createMockSupabase({
      papers: ownedPaperFixture(),
      paper_autosaves: {
        data: [
          {
            field_key: "shared_document",
            draft_text: JSON.stringify(rawSkeleton),
            updated_at: "2026-12-14T15:30:01.000Z",
          },
        ],
        error: null,
      },
    });

    const result = await loadPaperSnapshotContent(mock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
    });

    expect(result.found).toBe(true);
    if (!result.found) return;

    const snap = result.snapshot;
    expect(snap.contractVersion).toBe(6);
    expect(snap.paperId).toBe(PAPER_ID);
    expect(snap.userId).toBe(OWNER_ID);
    expect(snap.status).toBe("ok");
    expect(snap.source).toEqual({
      kind: "skeleton",
      docVersion: rawSkeleton.version,
      updatedAt: rawSkeleton.updatedAt,
      updatedBy: "student",
    });
    expect(snap.title).toBe("Servant Leadership in Practice");

    // Compare directly against raw stored JSON sections sorted by order.
    expect(snap.sections.map((s) => s.id)).toEqual(["intro", "body1"]);
    expect(snap.sections[0]).toEqual({
      id: "intro",
      title: "Introduction",
      role: "intro",
      order: 0,
      status: "open",
      sentences: [
        {
          id: "sent-i1",
          text: "Leadership begins with service.",
          order: 0,
          sourceIdeaIds: [],
          authoredBy: "student",
        },
      ],
      notes: [],
      textHash: hashSectionSavedText("Leadership begins with service."),
    });
    expect(snap.sections[1]).toEqual({
      id: "body1",
      title: "  First Body Section  ",
      role: "body",
      order: 1,
      status: "confirmed",
      sentences: [
        {
          id: "sent-b1",
          text: "  First body sentence. ",
          order: 0,
          sourceIdeaIds: ["idea-1"],
          authoredBy: "student",
        },
        {
          id: "sent-b2",
          text: "Second   body   sentence.",
          order: 1,
          sourceIdeaIds: ["idea-2"],
          authoredBy: "student",
        },
      ],
      notes: [
        { id: "note-b1", text: "  Cite Greenleaf ", addressed: true, tone: "idea" },
        { id: "note-b2", text: "Keep paragraph tight", addressed: false, tone: "direction" },
        { id: "note-b3", text: "Older note without tone", addressed: false },
      ],
      textHash: hashSectionSavedText("  First body sentence.  Second   body   sentence."),
    });
    expect("recordedVia" in snap.sections[0]!.sentences[0]!).toBe(false);
    expect("tone" in snap.sections[1]!.notes[2]!).toBe(false);
    expect(mock.queries.map((q) => q.table)).toEqual(["papers", "paper_autosaves"]);

    // Skeleton paired with a revisions row still reads the Skeleton and skips paper_draft_sentences.
    const withRevisionsMock = createMockSupabase({
      papers: ownedPaperFixture(),
      paper_autosaves: {
        data: [
          {
            field_key: "shared_document",
            draft_text: JSON.stringify(rawSkeleton),
            updated_at: "2026-12-14T15:30:01.000Z",
          },
          {
            field_key: "shared_document:revisions",
            draft_text: JSON.stringify([{ version: 7, at: "2026-12-14T15:30:00.000Z" }]),
            updated_at: "2026-12-14T15:30:01.000Z",
          },
        ],
        error: null,
      },
    });
    const withRevisionsRes = await loadPaperSnapshotContent(withRevisionsMock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
    });
    expect(withRevisionsRes).toEqual(result);
    expect(withRevisionsMock.queries.map((q) => q.table)).toEqual(["papers", "paper_autosaves"]);
  });

  it("case 03: valid empty Skeleton returns status empty for zero sections or note-only sections", () => {
    const zeroSectionsDoc = {
      v: 1,
      paperId: PAPER_ID,
      version: 0,
      title: null,
      updatedAt: "2026-12-14T10:00:00.000Z",
      updatedBy: "pau",
      sections: [],
    };
    const zeroSnap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [
        { field_key: "shared_document", draft_text: JSON.stringify(zeroSectionsDoc) },
      ],
      sentenceTableRows: null,
    });

    expect(zeroSnap.status).toBe("empty");
    expect(zeroSnap.source).toEqual({
      kind: "skeleton",
      docVersion: 0,
      updatedAt: "2026-12-14T10:00:00.000Z",
      updatedBy: "pau",
    });
    expect(zeroSnap.sections).toEqual([]);

    const noteOnlyDoc = {
      v: 1,
      paperId: PAPER_ID,
      version: 2,
      title: "Draft Title",
      updatedAt: "2026-12-14T10:05:00.000Z",
      updatedBy: "pau",
      sections: [
        {
          id: "intro",
          title: "Introduction",
          role: "intro",
          order: 0,
          status: "open",
          sentences: [],
          notes: [{ id: "n1", text: "Focus on sleep schedules", addressed: false }],
        },
      ],
    };
    const noteOnlySnap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [
        { field_key: "shared_document", draft_text: JSON.stringify(noteOnlyDoc) },
        { field_key: "draft:intro", draft_text: "Legacy sentence that must be ignored." },
      ],
      sentenceTableRows: null,
    });

    expect(noteOnlySnap.status).toBe("empty");
    expect(noteOnlySnap.source.kind).toBe("skeleton");
    expect(noteOnlySnap.sections).toHaveLength(1);
    expect(noteOnlySnap.sections[0]!.sentences).toEqual([]);
    expect(noteOnlySnap.sections[0]!.notes).toEqual([
      { id: "n1", text: "Focus on sleep schedules", addressed: false },
    ]);
  });

  it("case 04: Skeleton containing intentionally cleared sections keeps them empty", () => {
    const rawSkeleton = {
      v: 1,
      paperId: PAPER_ID,
      version: 4,
      title: "Later Start Times",
      updatedAt: "2026-12-14T11:00:00.000Z",
      updatedBy: "student",
      sections: [
        {
          id: "intro",
          title: "Introduction",
          role: "intro",
          order: 0,
          status: "confirmed",
          sentences: [{ id: "s1", text: "Teenagers need more sleep.", order: 0 }],
          notes: [],
        },
        {
          id: "body1",
          title: "Body 1",
          role: "body",
          order: 1,
          status: "open",
          prose: "",
          sentences: [{ id: "s-cleared", text: "   \n\t  ", order: 0 }],
          notes: [],
        },
        {
          id: "body2",
          title: "Body 2",
          role: "body",
          order: 2,
          status: "open",
          prose: "Stale prose that should not return when sentences array is empty.",
          sentences: [],
          notes: [],
        },
      ],
    };

    const snap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [
        {
          field_key: "shared_document",
          draft_text: JSON.stringify(rawSkeleton),
          updated_at: "2026-12-14T11:00:00.000Z",
        },
        {
          field_key: "draft:body1",
          draft_text: "Old body1 draft text.",
          updated_at: "2026-12-15T12:00:00.000Z",
        },
      ],
      sentenceTableRows: null,
    });

    expect(snap.status).toBe("ok");
    expect(snap.sections.map((s) => s.id)).toEqual(["intro", "body1", "body2"]);
    expect(snap.sections[0]!.sentences.map((s) => s.text)).toEqual([
      "Teenagers need more sleep.",
    ]);
    expect(snap.sections[1]!.sentences).toEqual([]);
    expect(snap.sections[1]!.textHash).toBe(hashSectionSavedText(""));
    expect(snap.sections[2]!.sentences).toEqual([]);
    expect(snap.sections[2]!.textHash).toBe(hashSectionSavedText(""));
  });

  it("case 05: previously deleted sections with newer legacy drafts stay absent", () => {
    const rawSkeleton = {
      v: 1,
      paperId: PAPER_ID,
      version: 5,
      title: "School Policy",
      updatedAt: "2026-12-10T10:00:00.000Z",
      updatedBy: "student",
      sections: [
        {
          id: "intro",
          title: "Introduction",
          role: "intro",
          order: 0,
          status: "confirmed",
          sentences: [{ id: "s-intro", text: "Intro stays.", order: 0 }],
          notes: [],
        },
      ],
    };

    const snap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [
        {
          field_key: "shared_document",
          draft_text: JSON.stringify(rawSkeleton),
          updated_at: "2026-12-10T10:00:00.000Z",
        },
        {
          field_key: "draft:body2",
          draft_text: "Resurrected body2 sentence from newer legacy row.",
          updated_at: "2026-12-15T20:00:00.000Z",
        },
        {
          field_key: "draft:body2:sentences",
          draft_text: JSON.stringify({
            v: 1,
            sentences: [{ id: "old-b2", text: "Resurrected body2.", order: 0 }],
          }),
          updated_at: "2026-12-15T20:00:00.000Z",
        },
      ],
      sentenceTableRows: [
        {
          section_key: "body2",
          sentence_id: "old-b2",
          position: 0,
          sentence_text: "Resurrected body2.",
        },
      ],
    });

    expect(snap.status).toBe("ok");
    expect(snap.source.kind).toBe("skeleton");
    expect(snap.sections.map((s) => s.id)).toEqual(["intro"]);
  });

  it("case 06: conflicting legacy and Skeleton content uses Skeleton only", () => {
    const rawSkeleton = {
      v: 1,
      paperId: PAPER_ID,
      version: 6,
      title: "Conflict Check",
      updatedAt: "2026-12-10T10:00:00.000Z",
      updatedBy: "student",
      sections: [
        {
          id: "intro",
          title: "Introduction",
          role: "intro",
          order: 0,
          status: "confirmed",
          sentences: [{ id: "s-x", text: "Skeleton says X.", order: 0 }],
          notes: [],
        },
      ],
    };

    const snap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [
        {
          field_key: "shared_document",
          draft_text: JSON.stringify(rawSkeleton),
          updated_at: "2026-12-10T10:00:00.000Z",
        },
        {
          field_key: "draft:intro",
          draft_text: "Newer legacy draft says Y.",
          updated_at: "2026-12-15T22:00:00.000Z",
        },
        {
          field_key: "draft:intro:sentences",
          draft_text: JSON.stringify({
            v: 1,
            sentences: [{ id: "s-y", text: "Newer legacy store says Y.", order: 0 }],
          }),
          updated_at: "2026-12-15T22:00:00.000Z",
        },
      ],
      sentenceTableRows: null,
    });

    expect(snap.sections).toHaveLength(1);
    expect(snap.sections[0]!.sentences).toEqual([
      {
        id: "s-x",
        text: "Skeleton says X.",
        order: 0,
        sourceIdeaIds: [],
        authoredBy: "student",
      },
    ]);
  });

  it("case 07: deleted notes with surviving legacy ideas keep Skeleton notes empty", () => {
    const rawSkeleton = {
      v: 1,
      paperId: PAPER_ID,
      version: 3,
      title: "Notes Removed",
      updatedAt: "2026-12-14T08:00:00.000Z",
      updatedBy: "student",
      sections: [
        {
          id: "intro",
          title: "Introduction",
          role: "intro",
          order: 0,
          status: "open",
          sentences: [{ id: "s1", text: "Opening line.", order: 0 }],
          notes: [],
        },
      ],
    };

    const loopSession = {
      sections: [
        {
          key: "intro",
          title: "Introduction",
          [LEGACY_ROLE_KEY]: "intro",
          ideas: ["Deleted brainstorming idea"],
          lockedNotes: ["Deleted locked note"],
        },
      ],
    };

    const snap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [
        { field_key: "shared_document", draft_text: JSON.stringify(rawSkeleton) },
        { field_key: "loop_session", draft_text: JSON.stringify(loopSession) },
      ],
      sentenceTableRows: null,
    });

    expect(snap.sections[0]!.notes).toEqual([]);
  });

  it("case 08: unreadable or malformed Skeleton returns unavailable and never falls back to legacy", () => {
    const legacyBackup: SnapshotAutosaveRow[] = [
      {
        field_key: "loop_session",
        draft_text: JSON.stringify({
          sections: [
            { key: "intro", title: "Introduction", [LEGACY_ROLE_KEY]: "intro", ideas: ["Idea"] },
          ],
        }),
        updated_at: "2026-12-10T10:00:00.000Z",
      },
      {
        field_key: "draft:intro",
        draft_text: "Legacy text that must never appear.",
        updated_at: "2026-12-10T10:00:00.000Z",
      },
    ];

    const malformedPayloads: Array<{ label: string; draftText: string | null }> = [
      { label: "null text", draftText: null },
      { label: "empty text", draftText: "" },
      { label: "whitespace text", draftText: "   \n\t  " },
      { label: "invalid JSON", draftText: "{not valid json" },
      { label: "JSON array", draftText: "[]" },
      { label: "JSON primitive", draftText: "42" },
      { label: "wrong v", draftText: JSON.stringify({ v: 2, version: 1, sections: [] }) },
      {
        label: "non-numeric version",
        draftText: JSON.stringify({ v: 1, version: "1", sections: [] }),
      },
      {
        label: "non-array sections",
        draftText: JSON.stringify({ v: 1, version: 1, sections: {} }),
      },
      {
        label: "non-object section",
        draftText: JSON.stringify({ v: 1, version: 1, sections: [null] }),
      },
      {
        label: "blank section id",
        draftText: JSON.stringify({ v: 1, version: 1, sections: [{ id: "   " }] }),
      },
      {
        label: "non-array sentences",
        draftText: JSON.stringify({
          v: 1,
          version: 1,
          sections: [{ id: "intro", sentences: "not-array" }],
        }),
      },
      {
        label: "sentence text not string",
        draftText: JSON.stringify({
          v: 1,
          version: 1,
          sections: [{ id: "intro", sentences: [{ id: "s1", text: 123 }] }],
        }),
      },
      {
        label: "note text not string",
        draftText: JSON.stringify({
          v: 1,
          version: 1,
          sections: [{ id: "intro", sentences: [], notes: [{ id: "n1", text: null }] }],
        }),
      },
    ];

    for (const variant of malformedPayloads) {
      const snap = buildPaperSnapshotContent({
        paperId: PAPER_ID,
        userId: OWNER_ID,
        autosaveRows: [
          { field_key: "shared_document", draft_text: variant.draftText },
          ...legacyBackup,
        ],
        sentenceTableRows: null,
        verifyLegacy: () => "verified",
      });

      expect(snap, `variant: ${variant.label}`).toEqual({
        contractVersion: 6,
        paperId: PAPER_ID,
        userId: OWNER_ID,
        status: "unavailable",
        source: {
          kind: "unavailable",
          docVersion: null,
          updatedAt: null,
          updatedBy: null,
        },
        title: null,
        sections: [],
      });
    }
  });

  it("case 09: simulated database read failures return unavailable without masking errors", async () => {
    // 1. papers ownership query error -> found: false, reason: "unavailable"
    const papersErrMock = createMockSupabase({
      papers: { data: null, error: { code: "08006", message: "connection failure" } },
    });
    const papersErrRes = await loadPaperSnapshotContent(papersErrMock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
    });
    expect(papersErrRes).toEqual({ found: false, reason: "unavailable" });
    expect(papersErrMock.queries.map((q) => q.table)).toEqual(["papers"]);

    // 2. paper_autosaves query error -> found: true, status: "unavailable"
    const autosaveErrMock = createMockSupabase({
      papers: ownedPaperFixture(),
      paper_autosaves: { data: null, error: { code: "57014", message: "statement timeout" } },
    });
    const autosaveErrRes = await loadPaperSnapshotContent(autosaveErrMock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
    });
    expect(autosaveErrRes).toEqual({
      found: true,
      snapshot: {
        contractVersion: 6,
        paperId: PAPER_ID,
        userId: OWNER_ID,
        status: "unavailable",
        source: {
          kind: "unavailable",
          docVersion: null,
          updatedAt: null,
          updatedBy: null,
        },
        title: null,
        sections: [],
      },
    });

    // 3. paper_draft_sentences query error on verified-legacy path -> status: "unavailable"
    const sentencesErrMock = createMockSupabase({
      papers: ownedPaperFixture(),
      paper_autosaves: {
        data: [
          {
            field_key: "draft:intro",
            draft_text: "Verified legacy draft.",
            updated_at: "2026-11-01T10:00:00.000Z",
          },
        ],
        error: null,
      },
      paper_draft_sentences: {
        data: null,
        error: { code: "XX000", message: "disk read failure" },
      },
    });
    const sentencesErrRes = await loadPaperSnapshotContent(sentencesErrMock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      verifyLegacy: () => "verified",
    });
    expect(sentencesErrRes).toEqual({
      found: true,
      snapshot: {
        contractVersion: 6,
        paperId: PAPER_ID,
        userId: OWNER_ID,
        status: "unavailable",
        source: {
          kind: "unavailable",
          docVersion: null,
          updatedAt: null,
          updatedBy: null,
        },
        title: null,
        sections: [],
      },
    });
    expect(sentencesErrMock.queries.map((q) => q.table)).toEqual([
      "papers",
      "paper_autosaves",
      "paper_draft_sentences",
    ]);

    // 4. paper_draft_sentences query error on the no-Skeleton path -> status: "unavailable"
    const noSkelSentencesErrMock = createMockSupabase({
      papers: ownedPaperFixture(),
      paper_autosaves: { data: [], error: null },
      paper_draft_sentences: {
        data: null,
        error: { code: "08006", message: "sentence table unreachable" },
      },
    });
    const noSkelSentencesErrRes = await loadPaperSnapshotContent(
      noSkelSentencesErrMock.supabase,
      {
        paperId: PAPER_ID,
        userId: OWNER_ID,
      },
    );
    expect(noSkelSentencesErrRes).toEqual({
      found: true,
      snapshot: {
        contractVersion: 6,
        paperId: PAPER_ID,
        userId: OWNER_ID,
        status: "unavailable",
        source: {
          kind: "unavailable",
          docVersion: null,
          updatedAt: null,
          updatedBy: null,
        },
        title: null,
        sections: [],
      },
    });
    expect(noSkelSentencesErrMock.queries.map((q) => q.table)).toEqual([
      "papers",
      "paper_autosaves",
      "paper_draft_sentences",
    ]);
  });

  it("case 10: verified legacy paper projects legacy rows without manufacturing metadata or ids", async () => {
    const loopSession = {
      sections: [
        {
          key: "intro",
          title: "Fallback Intro Title",
          skeletonTitle: "Authoritative Intro Heading",
          [LEGACY_ROLE_KEY]: "intro",
          status: "confirmed",
          lockedNotes: ["Locked thesis note"],
          ideas: ["Earlier unlocked idea"],
        },
        {
          key: "body1",
          title: "First Body",
          [LEGACY_ROLE_KEY]: "body",
          status: "open",
          ideas: ["Fallback idea when lockedNotes empty"],
        },
        {
          key: "body2",
          title: "Second Body",
          [LEGACY_ROLE_KEY]: "body",
          status: "confirmed",
        },
      ],
    };

    const autosaveRows: SnapshotAutosaveRow[] = [
      {
        field_key: "loop_session",
        draft_text: JSON.stringify(loopSession),
        updated_at: "2026-10-01T12:00:00.000Z",
      },
      {
        field_key: "draft:intro",
        draft_text: "Prose ignored because table rows win.",
        updated_at: "2026-10-02T12:00:00.000Z",
      },
      {
        field_key: "draft:body1:sentences",
        draft_text: JSON.stringify({
          v: 1,
          sentences: [
            { id: "store-s2", text: "Second from store.", order: 2, sourceIdeaIds: ["i2"] },
            { id: "", text: "First without id.", order: 0, sourceIdeaIds: [] },
          ],
        }),
        updated_at: "2026-10-05T14:30:00.000Z",
      },
      {
        field_key: "draft:body2",
        draft_text: "Dr. Kim studied sleep. Results were clear.",
        updated_at: "2026-10-03T09:00:00.000Z",
      },
      {
        field_key: "draft:zebra",
        draft_text: "Extra z section sentence.",
        updated_at: "not-an-iso-string",
      },
      {
        field_key: "draft:alpha",
        draft_text: "Extra a section sentence.",
        updated_at: "2026-10-04T08:00:00.000Z",
      },
    ];

    const tableRows: SnapshotSentenceTableRow[] = [
      {
        section_key: "intro",
        sentence_id: "tbl-s2",
        position: 1,
        sentence_text: "Second table sentence.",
        source_idea_ids: ["idea-b"],
      },
      {
        section_key: "intro",
        sentence_id: "tbl-s1",
        position: 0,
        sentence_text: "First table sentence.",
        source_idea_ids: ["idea-a"],
      },
    ];

    const verifySpy = vi.fn<LegacyVerification>(() => "verified");
    const mock = createMockSupabase({
      papers: ownedPaperFixture(),
      paper_autosaves: { data: autosaveRows, error: null },
      paper_draft_sentences: { data: tableRows, error: null },
    });

    const result = await loadPaperSnapshotContent(mock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      verifyLegacy: verifySpy,
    });

    expect(verifySpy).toHaveBeenCalledTimes(1);
    expect(verifySpy).toHaveBeenCalledWith({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      legacyRowKeys: [
        "draft:alpha",
        "draft:body1:sentences",
        "draft:body2",
        "draft:intro",
        "draft:zebra",
        "loop_session",
        "paper_draft_sentences",
      ],
    });

    expect(result.found).toBe(true);
    if (!result.found) return;

    const snap = result.snapshot;
    expect(snap.contractVersion).toBe(6);
    expect(snap.status).toBe("ok");
    expect(snap.source).toEqual({
      kind: "legacy_fallback",
      docVersion: null,
      updatedAt: "2026-10-05T14:30:00.000Z",
      updatedBy: "legacy",
    });
    expect(snap.title).toBeNull();
    expect(snap.sections.map((s) => s.id)).toEqual(["intro", "body1", "body2", "alpha", "zebra"]);

    expect(snap.sections[0]).toEqual({
      id: "intro",
      title: "Authoritative Intro Heading",
      role: "intro",
      order: 0,
      status: "confirmed",
      sentences: [
        {
          id: "tbl-s1",
          text: "First table sentence.",
          order: 0,
          sourceIdeaIds: ["idea-a"],
          authoredBy: "student",
        },
        {
          id: "tbl-s2",
          text: "Second table sentence.",
          order: 1,
          sourceIdeaIds: ["idea-b"],
          authoredBy: "student",
        },
      ],
      notes: [{ id: null, text: "Locked thesis note", addressed: false }],
      textHash: hashSectionSavedText("First table sentence. Second table sentence."),
    });
    expect("tone" in snap.sections[0]!.notes[0]!).toBe(false);

    expect(snap.sections[1]!.sentences).toEqual([
      {
        id: null,
        text: "First without id.",
        order: 0,
        sourceIdeaIds: [],
        authoredBy: "student",
      },
      {
        id: "store-s2",
        text: "Second from store.",
        order: 1,
        sourceIdeaIds: ["i2"],
        authoredBy: "student",
      },
    ]);
    expect(snap.sections[1]!.notes).toEqual([
      { id: null, text: "Fallback idea when lockedNotes empty", addressed: false },
    ]);

    expect(snap.sections[2]!.sentences).toEqual([
      {
        id: null,
        text: "Dr. Kim studied sleep. ",
        order: 0,
        sourceIdeaIds: [],
        authoredBy: "student",
      },
      {
        id: null,
        text: "Results were clear.",
        order: 1,
        sourceIdeaIds: [],
        authoredBy: "student",
      },
    ]);
    expect(snap.sections[2]!.sentences.map((s) => s.text).join("")).toBe(
      "Dr. Kim studied sleep. Results were clear.",
    );

    expect(snap.sections[3]).toEqual({
      id: "alpha",
      title: null,
      role: null,
      order: 3,
      status: null,
      sentences: [
        {
          id: null,
          text: "Extra a section sentence.",
          order: 0,
          sourceIdeaIds: [],
          authoredBy: "student",
        },
      ],
      notes: [],
      textHash: hashSectionSavedText("Extra a section sentence."),
    });

    // Malformed loop_session JSON on verified path -> unavailable
    const badLoopSnap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [
        { field_key: "loop_session", draft_text: "{broken loop" },
        { field_key: "draft:intro", draft_text: "Some draft." },
      ],
      sentenceTableRows: null,
      verifyLegacy: () => "verified",
    });
    expect(badLoopSnap.status).toBe("unavailable");
    expect(badLoopSnap.source.kind).toBe("unavailable");
    expect(badLoopSnap.sections).toEqual([]);

    // Verified legacy with loop_session sections only and zero sentences -> empty
    const emptyLegacySnap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [
        {
          field_key: "loop_session",
          draft_text: JSON.stringify({
            sections: [{ key: "intro", title: "Intro", [LEGACY_ROLE_KEY]: "intro" }],
          }),
        },
      ],
      sentenceTableRows: null,
      verifyLegacy: () => "verified",
    });
    expect(emptyLegacySnap.status).toBe("empty");
    expect(emptyLegacySnap.source.kind).toBe("legacy_fallback");
    expect(emptyLegacySnap.source.updatedAt).toBeNull();
    expect(emptyLegacySnap.sections[0]!.title).toBe("Intro");
    expect(emptyLegacySnap.sections[0]!.role).toBe("intro");
    expect(emptyLegacySnap.sections[0]!.status).toBeNull();

    // Verified legacy with only paper_draft_sentences rows passes "paper_draft_sentences" in legacyRowKeys
    const tableOnlyVerify = vi.fn<LegacyVerification>(() => "verified");
    const tableOnlySnap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [],
      sentenceTableRows: [
        {
          section_key: "intro",
          sentence_id: "tbl-only-1",
          position: 0,
          sentence_text: "Saved only in table.",
        },
      ],
      verifyLegacy: tableOnlyVerify,
    });
    expect(tableOnlyVerify).toHaveBeenCalledWith({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      legacyRowKeys: ["paper_draft_sentences"],
    });
    expect(tableOnlySnap.status).toBe("ok");
    expect(tableOnlySnap.source).toEqual({
      kind: "legacy_fallback",
      docVersion: null,
      updatedAt: null,
      updatedBy: "legacy",
    });
    expect(tableOnlySnap.sections).toHaveLength(1);
    expect(tableOnlySnap.sections[0]!.title).toBeNull();
    expect(tableOnlySnap.sections[0]!.role).toBeNull();
    expect(tableOnlySnap.sections[0]!.status).toBeNull();
    expect(tableOnlySnap.sections[0]!.sentences[0]!.text).toBe("Saved only in table.");
  });

  it("case 11: uncertain legacy history defaults to UNVERIFIED_LEGACY and returns unavailable", async () => {
    expect(
      UNVERIFIED_LEGACY({ paperId: PAPER_ID, userId: OWNER_ID, legacyRowKeys: ["draft:intro"] }),
    ).toBe("unverified");

    const expectedUnavailable = {
      contractVersion: 6 as const,
      paperId: PAPER_ID,
      userId: OWNER_ID,
      status: "unavailable" as const,
      source: {
        kind: "unavailable" as const,
        docVersion: null,
        updatedAt: null,
        updatedBy: null,
      },
      title: null,
      sections: [],
    };

    const mock = createMockSupabase({
      papers: ownedPaperFixture(),
      paper_autosaves: {
        data: [
          {
            field_key: "draft:intro",
            draft_text: "Unverified legacy sentence.",
            updated_at: "2026-10-01T10:00:00.000Z",
          },
        ],
        error: null,
      },
      paper_draft_sentences: { data: [], error: null },
    });

    const result = await loadPaperSnapshotContent(mock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
    });

    expect(result).toEqual({
      found: true,
      snapshot: expectedUnavailable,
    });
    expect(mock.queries.map((q) => q.table)).toEqual([
      "papers",
      "paper_autosaves",
      "paper_draft_sentences",
    ]);

    // (a) any shared_document:revisions row without shared_document -> always unavailable
    const revisionsOnlyVerify = vi.fn<LegacyVerification>(() => "verified");
    const revisionsOnlyMock = createMockSupabase({
      papers: ownedPaperFixture(),
      paper_autosaves: {
        data: [
          {
            field_key: "shared_document:revisions",
            draft_text: JSON.stringify([{ version: 1, at: "2026-12-10T10:00:00.000Z" }]),
            updated_at: "2026-12-10T10:00:00.000Z",
          },
        ],
        error: null,
      },
      paper_draft_sentences: { data: [], error: null },
    });
    const revisionsOnlyRes = await loadPaperSnapshotContent(revisionsOnlyMock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      verifyLegacy: revisionsOnlyVerify,
    });
    expect(revisionsOnlyRes).toEqual({ found: true, snapshot: expectedUnavailable });
    expect(revisionsOnlyVerify).not.toHaveBeenCalled();

    const revisionsWithLegacyVerify = vi.fn<LegacyVerification>(() => "verified");
    const revisionsWithLegacyMock = createMockSupabase({
      papers: ownedPaperFixture(),
      paper_autosaves: {
        data: [
          {
            field_key: "shared_document:revisions",
            draft_text: JSON.stringify([{ version: 2, at: "2026-12-11T10:00:00.000Z" }]),
            updated_at: "2026-12-11T10:00:00.000Z",
          },
          {
            field_key: "draft:intro",
            draft_text: "Legacy prose that must never project when revisions exist.",
            updated_at: "2026-10-01T10:00:00.000Z",
          },
        ],
        error: null,
      },
      paper_draft_sentences: {
        data: [
          {
            section_key: "intro",
            sentence_id: "s1",
            position: 0,
            sentence_text: "Table sentence that must never project when revisions exist.",
          },
        ],
        error: null,
      },
    });
    const revisionsWithLegacyRes = await loadPaperSnapshotContent(
      revisionsWithLegacyMock.supabase,
      {
        paperId: PAPER_ID,
        userId: OWNER_ID,
        verifyLegacy: revisionsWithLegacyVerify,
      },
    );
    expect(revisionsWithLegacyRes).toEqual({ found: true, snapshot: expectedUnavailable });
    expect(revisionsWithLegacyVerify).not.toHaveBeenCalled();

    const revisionsPureVerify = vi.fn<LegacyVerification>(() => "verified");
    const revisionsPureSnap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [
        {
          field_key: "shared_document:revisions",
          draft_text: "[]",
        },
      ],
      sentenceTableRows: [],
      verifyLegacy: revisionsPureVerify,
    });
    expect(revisionsPureSnap).toEqual(expectedUnavailable);
    expect(revisionsPureVerify).not.toHaveBeenCalled();

    // Regression: empty, whitespace-only, null, and malformed revisions rows all force unavailable
    // (never not_started and never legacy_fallback regardless of verifyLegacy).
    const degenerateRevisionRows: Array<{ label: string; draftText: string | null }> = [
      { label: "empty string", draftText: "" },
      { label: "whitespace only", draftText: "   \n\t  " },
      { label: "null content", draftText: null },
      { label: "malformed JSON", draftText: "{broken revisions json" },
    ];
    for (const revVariant of degenerateRevisionRows) {
      const bareVerify = vi.fn<LegacyVerification>(() => "verified");
      const barePureSnap = buildPaperSnapshotContent({
        paperId: PAPER_ID,
        userId: OWNER_ID,
        autosaveRows: [
          { field_key: "shared_document:revisions", draft_text: revVariant.draftText },
        ],
        sentenceTableRows: [],
        verifyLegacy: bareVerify,
      });
      expect(barePureSnap, `bare pure (${revVariant.label})`).toEqual(expectedUnavailable);
      expect(bareVerify).not.toHaveBeenCalled();

      const bareLoadMock = createMockSupabase({
        papers: ownedPaperFixture(),
        paper_autosaves: {
          data: [{ field_key: "shared_document:revisions", draft_text: revVariant.draftText }],
          error: null,
        },
        paper_draft_sentences: { data: [], error: null },
      });
      const bareLoadRes = await loadPaperSnapshotContent(bareLoadMock.supabase, {
        paperId: PAPER_ID,
        userId: OWNER_ID,
        verifyLegacy: bareVerify,
      });
      expect(bareLoadRes, `bare load (${revVariant.label})`).toEqual({
        found: true,
        snapshot: expectedUnavailable,
      });
      expect(bareVerify).not.toHaveBeenCalled();
      expect(bareLoadMock.queries.map((q) => q.table)).toEqual(["papers", "paper_autosaves"]);

      const withLegacyVerify = vi.fn<LegacyVerification>(() => "verified");
      const withLegacyPureSnap = buildPaperSnapshotContent({
        paperId: PAPER_ID,
        userId: OWNER_ID,
        autosaveRows: [
          { field_key: "shared_document:revisions", draft_text: revVariant.draftText },
          { field_key: "draft:intro", draft_text: "Legacy draft blocked by revisions row." },
        ],
        sentenceTableRows: [
          {
            section_key: "intro",
            sentence_id: "tbl-blocked",
            position: 0,
            sentence_text: "Table sentence blocked by revisions row.",
          },
        ],
        verifyLegacy: withLegacyVerify,
      });
      expect(withLegacyPureSnap, `with legacy pure (${revVariant.label})`).toEqual(
        expectedUnavailable,
      );
      expect(withLegacyVerify).not.toHaveBeenCalled();

      const withLegacyLoadMock = createMockSupabase({
        papers: ownedPaperFixture(),
        paper_autosaves: {
          data: [
            { field_key: "shared_document:revisions", draft_text: revVariant.draftText },
            { field_key: "draft:intro", draft_text: "Legacy draft blocked by revisions row." },
          ],
          error: null,
        },
        paper_draft_sentences: {
          data: [
            {
              section_key: "intro",
              sentence_id: "tbl-blocked",
              position: 0,
              sentence_text: "Table sentence blocked by revisions row.",
            },
          ],
          error: null,
        },
      });
      const withLegacyLoadRes = await loadPaperSnapshotContent(withLegacyLoadMock.supabase, {
        paperId: PAPER_ID,
        userId: OWNER_ID,
        verifyLegacy: withLegacyVerify,
      });
      expect(withLegacyLoadRes, `with legacy load (${revVariant.label})`).toEqual({
        found: true,
        snapshot: expectedUnavailable,
      });
      expect(withLegacyVerify).not.toHaveBeenCalled();
      expect(withLegacyLoadMock.queries.map((q) => q.table)).toEqual(["papers", "paper_autosaves"]);
    }

    // (b) paper_draft_sentences rows with no autosave content -> unavailable by default
    const tableOnlyRows: SnapshotSentenceTableRow[] = [
      {
        section_key: "intro",
        sentence_id: "tbl-1",
        position: 0,
        sentence_text: "Unverified table-only sentence.",
      },
    ];
    const tableOnlyMock = createMockSupabase({
      papers: ownedPaperFixture(),
      paper_autosaves: { data: [], error: null },
      paper_draft_sentences: { data: tableOnlyRows, error: null },
    });
    const tableOnlyRes = await loadPaperSnapshotContent(tableOnlyMock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
    });
    expect(tableOnlyRes).toEqual({ found: true, snapshot: expectedUnavailable });
    expect(tableOnlyMock.queries.map((q) => q.table)).toEqual([
      "papers",
      "paper_autosaves",
      "paper_draft_sentences",
    ]);

    const tableOnlySpy = vi.fn<LegacyVerification>(() => "unverified");
    const tableOnlySpyRes = await loadPaperSnapshotContent(tableOnlyMock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      verifyLegacy: tableOnlySpy,
    });
    expect(tableOnlySpyRes).toEqual({ found: true, snapshot: expectedUnavailable });
    expect(tableOnlySpy).toHaveBeenCalledWith({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      legacyRowKeys: ["paper_draft_sentences"],
    });

    // (c) pure helper with sentenceTableRows null and no Skeleton or legacy rows -> unavailable
    const nullTableVerify = vi.fn<LegacyVerification>(() => "verified");
    const nullTableSnap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [],
      sentenceTableRows: null,
      verifyLegacy: nullTableVerify,
    });
    expect(nullTableSnap).toEqual(expectedUnavailable);
    expect(nullTableVerify).not.toHaveBeenCalled();

    const nullTableNonLegacySnap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [
        { field_key: "conversation_memory", draft_text: JSON.stringify({ turns: [] }) },
        { field_key: "draft:intro:wip", draft_text: "scratch" },
      ],
      sentenceTableRows: null,
      verifyLegacy: nullTableVerify,
    });
    expect(nullTableNonLegacySnap).toEqual(expectedUnavailable);
    expect(nullTableVerify).not.toHaveBeenCalled();
  });

  it("case 12: missing sentence and note IDs stay null, and prose-only sections split with null IDs", () => {
    const rawSkeleton = {
      v: 1,
      paperId: PAPER_ID,
      version: 3,
      title: "Null IDs",
      updatedAt: "2026-12-14T12:00:00.000Z",
      updatedBy: "student",
      sections: [
        {
          id: "intro",
          title: "Intro",
          role: "intro",
          order: 0,
          status: "confirmed",
          sentences: [
            { text: "Omitted id sentence.", order: 0 },
            { id: null, text: "Explicit null id sentence.", order: 1 },
            { id: "   ", text: "Blank id sentence.", order: 2 },
          ],
          notes: [{ text: "Note without id", addressed: false }],
        },
        {
          id: "body1",
          title: "Prose Only Body",
          role: "body",
          order: 1,
          status: "confirmed",
          prose: "First prose sentence. Second prose sentence!",
          notes: [],
        },
      ],
    };

    const snap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [{ field_key: "shared_document", draft_text: JSON.stringify(rawSkeleton) }],
      sentenceTableRows: null,
    });

    expect(snap.sections[0]!.sentences.map((s) => s.id)).toEqual([null, null, null]);
    expect(snap.sections[0]!.notes[0]!.id).toBeNull();
    expect(snap.sections[1]!.sentences).toEqual([
      {
        id: null,
        text: "First prose sentence. ",
        order: 0,
        sourceIdeaIds: [],
        authoredBy: "student",
      },
      {
        id: null,
        text: "Second prose sentence!",
        order: 1,
        sourceIdeaIds: [],
        authoredBy: "student",
      },
    ]);
    expect(snap.sections[1]!.sentences.map((s) => s.text).join("")).toBe(
      "First prose sentence. Second prose sentence!",
    );
  });

  it("case 13: missing source metadata and section fields stay null while stored blank headings stay empty", () => {
    const rawSkeleton = {
      v: 1,
      paperId: PAPER_ID,
      version: 1,
      updatedBy: "unknown-actor",
      sections: [
        {
          id: "sec-missing",
          sentences: [{ id: "s1", text: "A single saved sentence." }],
        },
        {
          id: "sec-blank",
          title: "",
          role: "",
          status: "",
          sentences: [{ id: "s2", text: "Section with explicit blank heading." }],
        },
        {
          id: "sec-nonstring",
          title: 42,
          role: null,
          status: false,
          sentences: [{ id: "s3", text: "Section with non-string metadata." }],
        },
      ],
    };

    const snap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [
        {
          field_key: "shared_document",
          draft_text: JSON.stringify(rawSkeleton),
          updated_at: "2026-12-15T12:00:00.000Z",
        },
      ],
      sentenceTableRows: null,
    });

    expect(snap.contractVersion).toBe(6);
    expect(snap.title).toBeNull();
    expect(snap.source).toEqual({
      kind: "skeleton",
      docVersion: 1,
      updatedAt: null,
      updatedBy: null,
    });
    expect(snap.sections[0]).toEqual({
      id: "sec-missing",
      title: null,
      role: null,
      order: 0,
      status: null,
      sentences: [
        {
          id: "s1",
          text: "A single saved sentence.",
          order: 0,
          sourceIdeaIds: [],
          authoredBy: "student",
        },
      ],
      notes: [],
      textHash: hashSectionSavedText("A single saved sentence."),
    });
    expect(snap.sections[1]).toEqual({
      id: "sec-blank",
      title: "",
      role: "",
      order: 1,
      status: "",
      sentences: [
        {
          id: "s2",
          text: "Section with explicit blank heading.",
          order: 0,
          sourceIdeaIds: [],
          authoredBy: "student",
        },
      ],
      notes: [],
      textHash: hashSectionSavedText("Section with explicit blank heading."),
    });
    expect(snap.sections[2]).toEqual({
      id: "sec-nonstring",
      title: null,
      role: null,
      order: 2,
      status: null,
      sentences: [
        {
          id: "s3",
          text: "Section with non-string metadata.",
          order: 0,
          sourceIdeaIds: [],
          authoredBy: "student",
        },
      ],
      notes: [],
      textHash: hashSectionSavedText("Section with non-string metadata."),
    });

    // Legacy verified sections also keep explicitly stored "" headings distinct from missing (null).
    const legacyHeadingSnap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [
        {
          field_key: "loop_session",
          draft_text: JSON.stringify({
            sections: [
              { key: "blank-title", title: "" },
              { key: "blank-skel-title", skeletonTitle: "", title: "Old title" },
              { key: "missing-title" },
              { key: "spaced-title", title: "  Heading  " },
            ],
          }),
        },
      ],
      sentenceTableRows: [],
      verifyLegacy: () => "verified",
    });

    expect(legacyHeadingSnap.sections.map((s) => ({ id: s.id, title: s.title, role: s.role, status: s.status }))).toEqual([
      { id: "blank-title", title: "", role: null, status: null },
      { id: "blank-skel-title", title: "", role: null, status: null },
      { id: "missing-title", title: null, role: null, status: null },
      { id: "spaced-title", title: "  Heading  ", role: null, status: null },
    ]);
  });

  it("case 14: repeated reads produce deep-equal results even when Date.now changes", async () => {
    const rawSkeleton = {
      v: 1,
      paperId: PAPER_ID,
      version: 2,
      sections: [
        {
          id: "intro",
          title: "Intro",
          role: "intro",
          order: 0,
          status: "confirmed",
          prose: "One sentence. Two sentences.",
          notes: [{ text: "Keep concise" }],
        },
      ],
    };

    const mock = createMockSupabase({
      papers: ownedPaperFixture(),
      paper_autosaves: {
        data: [{ field_key: "shared_document", draft_text: JSON.stringify(rawSkeleton) }],
        error: null,
      },
    });

    const dateSpy = vi.spyOn(Date, "now");
    dateSpy.mockReturnValue(1700000000000);
    const firstLoad = await loadPaperSnapshotContent(mock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
    });

    dateSpy.mockReturnValue(1899999999000);
    const secondLoad = await loadPaperSnapshotContent(mock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
    });

    expect(firstLoad).toStrictEqual(secondLoad);

    // Also verify determinism on verified-legacy projection
    const legacyRows: SnapshotAutosaveRow[] = [
      {
        field_key: "draft:intro",
        draft_text: "Legacy line one. Legacy line two.",
        updated_at: "2026-10-01T10:00:00.000Z",
      },
    ];
    dateSpy.mockReturnValue(1700000000000);
    const firstLegacy = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: legacyRows,
      sentenceTableRows: null,
      verifyLegacy: () => "verified",
    });
    dateSpy.mockReturnValue(1950000000000);
    const secondLegacy = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: legacyRows,
      sentenceTableRows: null,
      verifyLegacy: () => "verified",
    });

    expect(firstLegacy).toStrictEqual(secondLegacy);
  });

  it("case 15: ownership and cross-user access protections block unauthorized reads and scope every query", async () => {
    const crossUserMock = createMockSupabase({
      papers: ownedPaperFixture(PAPER_ID, OWNER_ID),
      paper_autosaves: {
        data: [
          {
            field_key: "shared_document",
            draft_text: JSON.stringify({
              v: 1,
              version: 1,
              sections: [{ id: "intro", sentences: [{ id: "s1", text: "Private text." }] }],
            }),
          },
        ],
        error: null,
      },
    });

    const denied = await loadPaperSnapshotContent(crossUserMock.supabase, {
      paperId: PAPER_ID,
      userId: OTHER_USER_ID,
    });

    expect(denied).toEqual({ found: false, reason: "not_found" });
    expect(crossUserMock.queries.map((q) => q.table)).toEqual(["papers"]);
    expect(crossUserMock.queries[0]!.eqs).toContainEqual({
      column: "user_id",
      value: OTHER_USER_ID,
    });

    // Verified legacy path queries all three tables, and every single query must filter user_id.
    const ownerLegacyMock = createMockSupabase({
      papers: ownedPaperFixture(PAPER_ID, OWNER_ID),
      paper_autosaves: {
        data: [
          {
            field_key: "draft:intro",
            draft_text: "Owner legacy sentence.",
            updated_at: "2026-10-01T00:00:00.000Z",
          },
        ],
        error: null,
      },
      paper_draft_sentences: {
        data: [
          {
            section_key: "intro",
            sentence_id: "s1",
            position: 0,
            sentence_text: "Owner legacy sentence.",
          },
        ],
        error: null,
      },
    });

    const allowed = await loadPaperSnapshotContent(ownerLegacyMock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
      verifyLegacy: () => "verified",
    });

    expect(allowed.found).toBe(true);
    expect(ownerLegacyMock.queries.map((q) => q.table)).toEqual([
      "papers",
      "paper_autosaves",
      "paper_draft_sentences",
    ]);
    for (const query of ownerLegacyMock.queries) {
      expect(query.eqs).toContainEqual({ column: "user_id", value: OWNER_ID });
    }
  });

  it("case 16: reader performs strictly read-only select queries with zero writes across all paths", async () => {
    const scenarios: Array<{
      name: string;
      userId: string;
      autosaves: SnapshotAutosaveRow[];
      tableRows?: SnapshotSentenceTableRow[];
      verifyLegacy?: LegacyVerification;
    }> = [
      { name: "unstarted", userId: OWNER_ID, autosaves: [] },
      {
        name: "skeleton",
        userId: OWNER_ID,
        autosaves: [
          {
            field_key: "shared_document",
            draft_text: JSON.stringify({
              v: 1,
              version: 1,
              sections: [{ id: "intro", sentences: [{ id: "s1", text: "Hi." }] }],
            }),
          },
        ],
      },
      {
        name: "malformed",
        userId: OWNER_ID,
        autosaves: [{ field_key: "shared_document", draft_text: "{bad" }],
      },
      {
        name: "revisions-without-skeleton",
        userId: OWNER_ID,
        autosaves: [{ field_key: "shared_document:revisions", draft_text: "[{}]" }],
      },
      {
        name: "table-only-legacy",
        userId: OWNER_ID,
        autosaves: [],
        tableRows: [
          {
            section_key: "intro",
            sentence_id: "s1",
            position: 0,
            sentence_text: "Legacy.",
          },
        ],
      },
      {
        name: "unverified-legacy",
        userId: OWNER_ID,
        autosaves: [{ field_key: "draft:intro", draft_text: "Legacy." }],
      },
      {
        name: "verified-legacy",
        userId: OWNER_ID,
        autosaves: [{ field_key: "draft:intro", draft_text: "Legacy." }],
        verifyLegacy: () => "verified",
      },
      {
        name: "cross-user",
        userId: OTHER_USER_ID,
        autosaves: [],
      },
    ];

    const forbiddenMethods = new Set(["insert", "update", "upsert", "delete", "rpc"]);

    for (const scenario of scenarios) {
      const mock = createMockSupabase({
        papers: ownedPaperFixture(PAPER_ID, OWNER_ID),
        paper_autosaves: { data: scenario.autosaves, error: null },
        paper_draft_sentences: { data: scenario.tableRows ?? [], error: null },
      });

      await loadPaperSnapshotContent(mock.supabase, {
        paperId: PAPER_ID,
        userId: scenario.userId,
        verifyLegacy: scenario.verifyLegacy,
      });

      expect(mock.writeCalls, `scenario ${scenario.name}`).toEqual([]);
      for (const query of mock.queries) {
        expect(query.methods[0], `scenario ${scenario.name}`).toBe("select");
        for (const method of query.methods) {
          expect(forbiddenMethods.has(method), `scenario ${scenario.name}: ${method}`).toBe(false);
        }
      }
    }
  });

  it("case 17: preserves exact student sentence and note text on Skeleton and verified-legacy paths", () => {
    const rawSentenceA = "  Leading   multiple   spaces\nwith embedded break.  ";
    const rawSentenceB = "\tSecond\tline   kept\n\nverbatim. ";
    const rawNoteA = "  Remember   two  spaces\nand a break.  ";
    const rawNoteB = "\nTrailing   spaces kept   ";

    const rawSkeleton = {
      v: 1,
      paperId: PAPER_ID,
      version: 9,
      title: "Exact Writing",
      updatedAt: "2026-12-15T10:00:00.000Z",
      updatedBy: "student",
      sections: [
        {
          id: "body1",
          title: "  Body   One\nSubheading ",
          role: "body",
          order: 0,
          status: "open",
          sentences: [
            { id: "s1", text: rawSentenceA, order: 0 },
            { id: "s-cleared", text: "   \n\t  ", order: 1 },
            { id: "s2", text: rawSentenceB, order: 2 },
          ],
          notes: [
            { id: "n1", text: rawNoteA, addressed: false, tone: "idea" },
            { id: "n-cleared", text: " \n\t ", addressed: false },
            { id: null, text: rawNoteB, addressed: true },
          ],
        },
      ],
    };

    const skelSnap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [{ field_key: "shared_document", draft_text: JSON.stringify(rawSkeleton) }],
      sentenceTableRows: null,
    });

    expect(skelSnap.contractVersion).toBe(6);
    expect(skelSnap.status).toBe("ok");
    expect(skelSnap.sections).toHaveLength(1);
    expect(skelSnap.sections[0]!.title).toBe("  Body   One\nSubheading ");
    expect(skelSnap.sections[0]!.sentences).toEqual([
      {
        id: "s1",
        text: rawSentenceA,
        order: 0,
        sourceIdeaIds: [],
        authoredBy: "student",
      },
      {
        id: "s2",
        text: rawSentenceB,
        order: 1,
        sourceIdeaIds: [],
        authoredBy: "student",
      },
    ]);
    expect(skelSnap.sections[0]!.notes).toEqual([
      { id: "n1", text: rawNoteA, addressed: false, tone: "idea" },
      { id: null, text: rawNoteB, addressed: true },
    ]);
    expect(skelSnap.sections[0]!.textHash).toBe(
      hashSectionSavedText(`${rawSentenceA} ${rawSentenceB}`),
    );

    // Verified-legacy path: exact preservation across table rows, sentence store, and loop notes.
    const legacyTableText = "  Table   sentence\nwith break.  ";
    const legacyStoreText = "  Store   sentence\nkept exact. ";
    const legacyLockedNote = "  Locked   note\nwith break  ";
    const legacyIdeaNote = "  Idea   note\nkept verbatim ";

    const legacySnap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [
        {
          field_key: "loop_session",
          draft_text: JSON.stringify({
            sections: [
              {
                key: "intro",
                title: "  Intro  ",
                [LEGACY_ROLE_KEY]: "intro",
                status: "confirmed",
                lockedNotes: ["   \n ", legacyLockedNote],
              },
              {
                key: "body1",
                title: "Body 1",
                [LEGACY_ROLE_KEY]: "body",
                status: "open",
                ideas: [legacyIdeaNote, "\t  "],
              },
            ],
          }),
          updated_at: "2026-10-01T12:00:00.000Z",
        },
        {
          field_key: "draft:body1:sentences",
          draft_text: JSON.stringify({
            v: 1,
            sentences: [
              { id: "st-cleared", text: "  \n ", order: 0 },
              { id: "st-1", text: legacyStoreText, order: 1 },
            ],
          }),
          updated_at: "2026-10-02T12:00:00.000Z",
        },
      ],
      sentenceTableRows: [
        {
          section_key: "intro",
          sentence_id: "tbl-cleared",
          position: 0,
          sentence_text: "  \n\t ",
        },
        {
          section_key: "intro",
          sentence_id: "tbl-1",
          position: 1,
          sentence_text: legacyTableText,
        },
      ],
      verifyLegacy: () => "verified",
    });

    expect(legacySnap.contractVersion).toBe(6);
    expect(legacySnap.status).toBe("ok");
    expect(legacySnap.sections[0]!.title).toBe("  Intro  ");
    expect(legacySnap.sections[0]!.sentences.map((s) => s.text)).toEqual([legacyTableText]);
    expect(legacySnap.sections[0]!.notes).toEqual([
      { id: null, text: legacyLockedNote, addressed: false },
    ]);
    expect(legacySnap.sections[0]!.textHash).toBe(hashSectionSavedText(legacyTableText));
    expect(legacySnap.sections[1]!.sentences.map((s) => s.text)).toEqual([legacyStoreText]);
    expect(legacySnap.sections[1]!.notes).toEqual([
      { id: null, text: legacyIdeaNote, addressed: false },
    ]);
    expect(legacySnap.sections[1]!.textHash).toBe(hashSectionSavedText(legacyStoreText));
  });

  it("case 18: prose-only sections cut exact contiguous spans on Skeleton and verified-legacy paths", () => {
    const assertExactProseSpans = (
      rawProse: string,
      sentences: Array<{
        id: string | null;
        text: string;
        order: number;
        sourceIdeaIds: string[];
        authoredBy: "student";
      }>,
    ) => {
      expect(sentences.length).toBeGreaterThan(0);
      let cursor = 0;
      for (let pos = 0; pos < sentences.length; pos += 1) {
        const sent = sentences[pos]!;
        expect(sent.id).toBeNull();
        expect(sent.order).toBe(pos);
        expect(sent.sourceIdeaIds).toEqual([]);
        expect(sent.authoredBy).toBe("student");
        expect(sent.text.trim().length).toBeGreaterThan(0);
        expect(rawProse.slice(cursor, cursor + sent.text.length)).toBe(sent.text);
        cursor += sent.text.length;
      }
      expect(cursor).toBe(rawProse.length);
      expect(sentences.map((s) => s.text).join("")).toBe(rawProse);
    };

    const skeletonComplexProse =
      '  \nProf. Dana Ruiz cited the U.S. study on Dec. 5, e.g. sleep logs, etc. for John F. Kennedy.   \n\nShe asked, "Did Dr. Kim verify the results?!"  \t(Kim, 2020)\n\nYes, the team confirmed it (Smith, n.d.).   \n  ';
    const quotesAndBracketsProse = "  (First note.)   [Second item!]  'Third quote?'  Done.  ";
    const singleLineBreakProse = "  Single sentence\nwith a break and trailing space.   \n";

    const rawSkeleton = {
      v: 1,
      paperId: PAPER_ID,
      version: 10,
      title: "Prose Preservation",
      updatedAt: "2026-12-15T18:00:00.000Z",
      updatedBy: "student",
      sections: [
        {
          id: "intro",
          title: "Intro",
          role: "intro",
          order: 0,
          status: "open",
          prose: skeletonComplexProse,
          notes: [],
        },
        {
          id: "body1",
          title: "Body 1",
          role: "body",
          order: 1,
          status: "open",
          prose: quotesAndBracketsProse,
          notes: [],
        },
        {
          id: "body2",
          title: "Body 2",
          role: "body",
          order: 2,
          status: "open",
          prose: singleLineBreakProse,
          notes: [],
        },
        {
          id: "cleared",
          title: "Cleared",
          role: "body",
          order: 3,
          status: "open",
          prose: "   \n\t  ",
          notes: [],
        },
      ],
    };

    const skelSnap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [{ field_key: "shared_document", draft_text: JSON.stringify(rawSkeleton) }],
      sentenceTableRows: null,
    });

    expect(skelSnap.status).toBe("ok");
    assertExactProseSpans(skeletonComplexProse, skelSnap.sections[0]!.sentences);
    expect(skelSnap.sections[0]!.sentences.map((s) => s.text)).toEqual([
      "  \nProf. Dana Ruiz cited the U.S. study on Dec. 5, e.g. sleep logs, etc. for John F. Kennedy.   \n\n",
      'She asked, "Did Dr. Kim verify the results?!"  \t(Kim, 2020)\n\n',
      "Yes, the team confirmed it (Smith, n.d.).   \n  ",
    ]);

    assertExactProseSpans(quotesAndBracketsProse, skelSnap.sections[1]!.sentences);
    expect(skelSnap.sections[1]!.sentences.map((s) => s.text)).toEqual([
      "  (First note.)   ",
      "[Second item!]  ",
      "'Third quote?'  ",
      "Done.  ",
    ]);

    assertExactProseSpans(singleLineBreakProse, skelSnap.sections[2]!.sentences);
    expect(skelSnap.sections[2]!.sentences.map((s) => s.text)).toEqual([singleLineBreakProse]);

    expect(skelSnap.sections[3]!.sentences).toEqual([]);

    // Skeleton whose only prose section is whitespace stays empty.
    const blankProseOnlySnap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [
        {
          field_key: "shared_document",
          draft_text: JSON.stringify({
            v: 1,
            paperId: PAPER_ID,
            version: 1,
            sections: [{ id: "intro", prose: " \n\t  " }],
          }),
        },
      ],
      sentenceTableRows: null,
    });
    expect(blankProseOnlySnap.status).toBe("empty");
    expect(blankProseOnlySnap.sections[0]!.sentences).toEqual([]);

    // Verified-legacy prose-only path: exact contiguous spans, abbreviations, quotes, line breaks, and blank checks.
    const legacyComplexProse =
      "\t  He wrote, “Start at 8:30 a.m. in the U.K.”   \nThen Dr. Lee added (see pp. 4-5)!  \nFinal note (Lee, 2021).  ";
    const legacyTrailingCiteProse =
      "  Sleep matters.   (Kim, 2020)  \n\nProf. Ruiz agreed on Jan. 4.  ";
    const legacyIntraLineBreakProse = "  Dr.\nKim studied\nsleep.   \nNext\nline!  ";

    const legacySnap = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [
        {
          field_key: "loop_session",
          draft_text: JSON.stringify({
            sections: [
              { key: "intro", title: "Intro", [LEGACY_ROLE_KEY]: "intro", status: "open" },
              { key: "body1", title: "Body 1", [LEGACY_ROLE_KEY]: "body", status: "open" },
              { key: "body2", title: "Body 2", [LEGACY_ROLE_KEY]: "body", status: "open" },
              { key: "cleared", title: "Cleared", [LEGACY_ROLE_KEY]: "body", status: "open" },
            ],
          }),
          updated_at: "2026-10-01T12:00:00.000Z",
        },
        {
          field_key: "draft:intro",
          draft_text: legacyComplexProse,
          updated_at: "2026-10-02T12:00:00.000Z",
        },
        {
          field_key: "draft:body1",
          draft_text: legacyTrailingCiteProse,
          updated_at: "2026-10-03T12:00:00.000Z",
        },
        {
          field_key: "draft:body2",
          draft_text: legacyIntraLineBreakProse,
          updated_at: "2026-10-03T13:00:00.000Z",
        },
        {
          field_key: "draft:cleared",
          draft_text: "  \n\t  ",
          updated_at: "2026-10-04T12:00:00.000Z",
        },
      ],
      sentenceTableRows: [],
      verifyLegacy: () => "verified",
    });

    expect(legacySnap.status).toBe("ok");
    expect(legacySnap.source).toMatchObject({ [LEGACY_ROLE_KEY]: "legacy_fallback" });
    assertExactProseSpans(legacyComplexProse, legacySnap.sections[0]!.sentences);
    expect(legacySnap.sections[0]!.sentences.map((s) => s.text)).toEqual([
      "\t  He wrote, “Start at 8:30 a.m. in the U.K.”   \n",
      "Then Dr. Lee added (see pp. 4-5)!  \n",
      "Final note (Lee, 2021).  ",
    ]);

    assertExactProseSpans(legacyTrailingCiteProse, legacySnap.sections[1]!.sentences);
    expect(legacySnap.sections[1]!.sentences.map((s) => s.text)).toEqual([
      "  Sleep matters.   (Kim, 2020)  \n\n",
      "Prof. Ruiz agreed on Jan. 4.  ",
    ]);

    assertExactProseSpans(legacyIntraLineBreakProse, legacySnap.sections[2]!.sentences);
    expect(legacySnap.sections[2]!.sentences.map((s) => s.text)).toEqual([
      "  Dr.\nKim studied\nsleep.   \n",
      "Next\nline!  ",
    ]);

    expect(legacySnap.sections[3]!.sentences).toEqual([]);
  });

  it("case 19: prose splitter matches splitSentences across broad corpus on Skeleton and verified-legacy paths", () => {
    const readSkeletonProse = (prose: string) =>
      buildPaperSnapshotContent({
        paperId: PAPER_ID,
        userId: OWNER_ID,
        autosaveRows: [
          {
            field_key: "shared_document",
            draft_text: JSON.stringify({
              v: 1,
              paperId: PAPER_ID,
              version: 11,
              title: "Splitter Parity",
              updatedAt: "2026-12-15T20:00:00.000Z",
              updatedBy: "student",
              sections: [
                {
                  id: "body1",
                  title: "Body 1",
                  role: "body",
                  order: 0,
                  status: "open",
                  prose,
                  notes: [],
                },
              ],
            }),
          },
        ],
        sentenceTableRows: null,
      });

    const readLegacyProse = (prose: string) =>
      buildPaperSnapshotContent({
        paperId: PAPER_ID,
        userId: OWNER_ID,
        autosaveRows: [
          {
            field_key: "loop_session",
            draft_text: JSON.stringify({
              sections: [
                {
                  key: "body1",
                  title: "Body 1",
                  [LEGACY_ROLE_KEY]: "body",
                  status: "open",
                },
              ],
            }),
            updated_at: "2026-10-01T12:00:00.000Z",
          },
          {
            field_key: "draft:body1",
            draft_text: prose,
            updated_at: "2026-10-02T12:00:00.000Z",
          },
        ],
        sentenceTableRows: [],
        verifyLegacy: () => "verified",
      });

    const assertContiguousNullIdSpans = (
      label: string,
      pathLabel: string,
      prose: string,
      snap: ReturnType<typeof buildPaperSnapshotContent>,
    ) => {
      const sentences = snap.sections[0]!.sentences;

      if (prose.trim().length === 0) {
        expect(snap.status, `${pathLabel} [${label}] empty status`).toBe("empty");
        expect(sentences, `${pathLabel} [${label}] empty list`).toEqual([]);
        return;
      }

      expect(snap.status, `${pathLabel} [${label}] ok status`).toBe("ok");
      expect(sentences.length, `${pathLabel} [${label}] non-empty`).toBeGreaterThan(0);

      let cursor = 0;
      for (let pos = 0; pos < sentences.length; pos += 1) {
        const sent = sentences[pos]!;
        expect(sent.id, `${pathLabel} [${label}] slot ${pos} null id`).toBeNull();
        expect(sent.order, `${pathLabel} [${label}] slot ${pos} order`).toBe(pos);
        expect(sent.sourceIdeaIds, `${pathLabel} [${label}] slot ${pos} ideas`).toEqual([]);
        expect(sent.authoredBy, `${pathLabel} [${label}] slot ${pos} author`).toBe("student");
        expect(
          sent.text.trim().length,
          `${pathLabel} [${label}] slot ${pos} non-blank`,
        ).toBeGreaterThan(0);
        expect(
          prose.slice(cursor, cursor + sent.text.length),
          `${pathLabel} [${label}] slot ${pos} contiguous slice`,
        ).toBe(sent.text);
        cursor += sent.text.length;
      }

      expect(cursor, `${pathLabel} [${label}] full coverage`).toBe(prose.length);
      expect(
        sentences.map((s) => s.text).join(""),
        `${pathLabel} [${label}] exact join`,
      ).toBe(prose);
    };

    const corpus: Array<{ label: string; prose: string }> = [
      {
        label: "abbreviations",
        prose:
          "Dr. Kim studied U.S. sleep norms, e.g. bedtime logs, i.e. nightly charts, at 8:30 a.m. and 9:00 p.m. in the U.K. lab. We packed pens, notes, etc. for class. Later we added snacks, etc. Next we began.",
      },
      {
        label: "titles",
        prose:
          "Prof. Dana Ruiz, Mr. Lee, Mrs. Ortiz, Ms. Park, and Mx. Cho met Hon. Sen. Adams, Rep. Cole, Gov. Shaw, Rev. Bell, and Gen. Grant on St. Clair Ave. near Mt. Hood Blvd. See Ch. 3, Sec. 2, Vol. 4, Eq. 7, pp. 10-12, fig. 1, approx. 5 units from Acme Inc. vs. Beta Corp. Ltd. Co. dept. records. Both groups agreed.",
      },
      {
        label: "initials",
        prose:
          "John F. Kennedy spoke with Martin L. King about civic duty. Later W. E. B. Du Bois and J. R. Smith appeared in the essay.",
      },
      {
        label: "months with day",
        prose:
          "Trials ran from Jan. 4 through Feb. 14, Mar. 3, Apr. 10, Jun. 1, Jul. 4, Aug. 20, Sep. 9, Sept. 12, Oct. 31, Nov. 11, and Dec. 5. Work paused in Dec. Next term it resumed.",
      },
      {
        label: "parenthetical citations with years and n.d.",
        prose:
          "(Smith, 2020) opened the debate. Earlier surveys (Jones, 1998; Lee, n.d., pp. 2-3) and newer reports (Smith et al., 2020a, p. 4) backed the claim. One brief (UNESCO, n.d.) stayed neutral.",
      },
      {
        label: "trailing citations with years and n.d.",
        prose:
          "Clinical trials tested fluoxetine. (Smith, 2020). Patients improved quickly. (Smith, 2020) Did sleep also improve? (Lee, n.d.) Results were strong! (Adams, 2021a). Final note holds. (Brown, 1999)   ",
      },
      {
        label: "trailing citations after quotes and non-citation parens",
        prose:
          'She asked, "Did Dr. Kim verify the results?!"  (Kim, 2020)  "Yes, the team confirmed it." (Smith, n.d.) Sentence four happened in February. (qa) First claim. (2020) was a turning point.',
      },
      {
        label: "quotes and closing brackets",
        prose:
          '  (First note.)   [Second item!]  \'Third quote?\'  "Fourth line."  “Fifth line!”  ‘Sixth line?’  (Nested "quote.")  Done.  ',
      },
      {
        label: "question marks, exclamation marks, and ellipses",
        prose: "Wait... Really?! Yes!! Are we sure? Absolutely! One last check.",
      },
      {
        label: "multiple spaces",
        prose:
          "First   sentence   with   wide   gaps.    Second   sentence?   Third   line!   (Kim, 2020)   Fourth.",
      },
      {
        label: "tabs",
        prose: "\tProf. Dana Ruiz\tmet\tDr. Kim.\t\tDid they review\tthe U.S. data?\t\n\tYes!\t",
      },
      {
        label: "leading and trailing whitespace",
        prose: "   \n\t  Opening line on Jan. 4.   Closing line (Lee, 2021).  \t\n   ",
      },
      {
        label: "embedded line breaks",
        prose:
          "Prof. Dana Ruiz\nreviewed the U.S.\nstudy on Dec. 5\nwith Dr.\nKim. Then\nthey wrote\nthe summary!",
      },
      {
        label: "line breaks between sentences",
        prose:
          "First sentence.\nSecond sentence?\n\nThird sentence!\r\nFourth sentence.\n   \nFifth sentence.",
      },
      {
        label: "single sentence with terminal mark",
        prose: "  Dr. Kim and Prof. Ruiz met on Dec. 5 in the U.S. lab (Smith, n.d.).  ",
      },
      {
        label: "single sentence without terminal mark and embedded break",
        prose: "  \tSingle sentence\nwithout closing punctuation  \n ",
      },
      {
        label: "blank empty string",
        prose: "",
      },
      {
        label: "whitespace spaces only",
        prose: "     ",
      },
      {
        label: "whitespace mixed tabs and newlines",
        prose: "  \n\t\r\n  ",
      },
    ];

    for (const entry of corpus) {
      const expectedPieces = splitSentences(entry.prose);

      const skelSnap = readSkeletonProse(entry.prose);
      assertContiguousNullIdSpans(entry.label, "skeleton", entry.prose, skelSnap);
      expect(
        skelSnap.sections[0]!.sentences.map((s) => s.text.trim()),
        `skeleton [${entry.label}] trimmed parity`,
      ).toEqual(expectedPieces);

      const legacySnap = readLegacyProse(entry.prose);
      assertContiguousNullIdSpans(entry.label, "legacy", entry.prose, legacySnap);
      expect(
        legacySnap.sections[0]!.sentences.map((s) => s.text.trim()),
        `legacy [${entry.label}] trimmed parity`,
      ).toEqual(expectedPieces);
    }

    // Non-space whitespace (\t or \n) right before a trailing citation:
    // Both splitters cut at the same sentence boundaries, while splitSentences maps that
    // protected gap to ASCII spaces and the reader keeps the exact original characters.
    const trailingGapCases: Array<{
      label: string;
      prose: string;
      expectedReaderTrimmed: string[];
      expectedSplitSentences: string[];
    }> = [
      {
        label: "tab before trailing citation",
        prose:
          'She asked, "Did Dr. Kim verify the results?!"  \t(Kim, 2020)\n\nYes, the team confirmed it (Smith, n.d.).',
        expectedReaderTrimmed: [
          'She asked, "Did Dr. Kim verify the results?!"  \t(Kim, 2020)',
          "Yes, the team confirmed it (Smith, n.d.).",
        ],
        expectedSplitSentences: [
          'She asked, "Did Dr. Kim verify the results?!"   (Kim, 2020)',
          "Yes, the team confirmed it (Smith, n.d.).",
        ],
      },
      {
        label: "newline before trailing citation",
        prose: "Results held.\n(Kim, 2020)\nNext sentence.",
        expectedReaderTrimmed: ["Results held.\n(Kim, 2020)", "Next sentence."],
        expectedSplitSentences: ["Results held. (Kim, 2020)", "Next sentence."],
      },
    ];

    for (const entry of trailingGapCases) {
      const sharedPieces = splitSentences(entry.prose);
      expect(sharedPieces, `splitSentences [${entry.label}]`).toEqual(entry.expectedSplitSentences);

      for (const [pathLabel, snap] of [
        ["skeleton", readSkeletonProse(entry.prose)],
        ["legacy", readLegacyProse(entry.prose)],
      ] as const) {
        assertContiguousNullIdSpans(entry.label, pathLabel, entry.prose, snap);
        const trimmed = snap.sections[0]!.sentences.map((s) => s.text.trim());
        expect(trimmed, `${pathLabel} [${entry.label}] reader trimmed`).toEqual(
          entry.expectedReaderTrimmed,
        );
        expect(
          trimmed.map((s) => s.replace(/\s+/g, " ")),
          `${pathLabel} [${entry.label}] boundary parity`,
        ).toEqual(sharedPieces.map((s) => s.replace(/\s+/g, " ")));
      }
    }
  });

  it("regression: D1 emits the shared canonical contract version across all load outcomes", async () => {
    expect(PAPER_SNAPSHOT_CONTRACT_VERSION).toBe(6);

    const notStarted = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [],
      sentenceTableRows: [],
    });
    expect(notStarted.contractVersion).toBe(PAPER_SNAPSHOT_CONTRACT_VERSION);

    const skeletonOk = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [
        {
          field_key: "shared_document",
          draft_text: JSON.stringify({
            v: 1,
            version: 1,
            sections: [{ id: "intro", sentences: [{ id: "s1", text: "Line one." }] }],
          }),
        },
      ],
      sentenceTableRows: null,
    });
    expect(skeletonOk.contractVersion).toBe(PAPER_SNAPSHOT_CONTRACT_VERSION);

    const verifiedLegacy = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [{ field_key: "draft:intro", draft_text: "Legacy line." }],
      sentenceTableRows: [],
      verifyLegacy: () => "verified",
    });
    expect(verifiedLegacy.contractVersion).toBe(PAPER_SNAPSHOT_CONTRACT_VERSION);

    const unavailable = buildPaperSnapshotContent({
      paperId: PAPER_ID,
      userId: OWNER_ID,
      autosaveRows: [{ field_key: "shared_document", draft_text: "{broken" }],
      sentenceTableRows: null,
    });
    expect(unavailable.contractVersion).toBe(PAPER_SNAPSHOT_CONTRACT_VERSION);

    const dbErrMock = createMockSupabase({
      papers: ownedPaperFixture(),
      paper_autosaves: { data: null, error: { message: "read failure" } },
    });
    const dbErrRes = await loadPaperSnapshotContent(dbErrMock.supabase, {
      paperId: PAPER_ID,
      userId: OWNER_ID,
    });
    expect(dbErrRes.found).toBe(true);
    if (dbErrRes.found) {
      expect(dbErrRes.snapshot.contractVersion).toBe(PAPER_SNAPSHOT_CONTRACT_VERSION);
    }
  });

  it("guard: reader remains unwired across app, components, and lib", () => {
    const repoRoot = path.resolve(__dirname, "..", "..");
    const allowedFiles = new Set([
      path.resolve(repoRoot, "lib", "server", "papers", "paper-snapshot-content.ts"),
      path.resolve(repoRoot, "lib", "server", "papers", "paper-snapshot-d2.ts"),
    ]);
    const dirsToScan = ["app", "components", "lib"].map((d) => path.join(repoRoot, d));
    const importers: string[] = [];

    for (const dir of dirsToScan) {
      for (const filePath of listFilesRecursive(dir)) {
        if (allowedFiles.has(path.resolve(filePath))) continue;
        const sourceText = fs.readFileSync(filePath, "utf8");
        if (sourceText.includes("paper-snapshot-content")) {
          importers.push(path.relative(repoRoot, filePath));
        }
      }
    }

    expect(importers).toEqual([]);
  });
});
