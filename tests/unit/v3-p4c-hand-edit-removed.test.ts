import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { createSerialSentenceSaveQueue } from "@/lib/drafting/serial-section-sentence-save";
import {
  nextSentenceStoreForSectionSave,
  sentenceAutosaveRow,
} from "@/lib/papers/section-sentence-save";
import { encodeSectionSentenceStore } from "@/lib/papers/sentence-records";
import * as useSharedDocModule from "@/lib/papers/use-shared-document";
import {
  draftSentenceRowsFromStore,
  isMissingDraftSentencesTableError,
  loadPaperDraftSentences,
  mergeAutosaveSentenceRecords,
  resolveExistingSectionStoreRaw,
  sentenceRecordsBySectionFromDbRows,
  syncSectionDraftSentences,
  type PaperDraftSentenceDbRow,
} from "@/lib/server/papers/draft-sentences-store";
import * as skeletonSections from "@/lib/skeleton/sections";

const ROOT = process.cwd();

function collectSourceFiles(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      collectSourceFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.(test|spec)\.(ts|tsx)$/.test(name)) {
      out.push(relative(ROOT, full).split("\\").join("/"));
    }
  }
}

describe("Phase 4c: skeleton-hand-edit.tsx and living-model.ts removed", () => {
  it("removes skeleton-hand-edit.tsx, living-model.ts, and superseded legacy test files from disk", () => {
    expect(existsSync("components/skeleton/skeleton-hand-edit.tsx")).toBe(false);
    expect(existsSync("lib/skeleton/living-model.ts")).toBe(false);
    expect(existsSync("tests/unit/living-skeleton-sibling-trust.test.ts")).toBe(false);
    expect(existsSync("tests/unit/living-skeleton-storage.test.ts")).toBe(false);
    expect(existsSync("tests/unit/skeleton-hand-edit.test.ts")).toBe(false);
  });

  it("removes all live imports of skeleton-hand-edit, living-model, and getSharedDocumentQueuedSeq", () => {
    const liveFiles: string[] = [];
    for (const root of ["app", "components", "lib"]) {
      collectSourceFiles(join(ROOT, root), liveFiles);
    }
    const offending: string[] = [];
    for (const relPath of liveFiles) {
      const src = readFileSync(join(ROOT, relPath), "utf8");
      if (
        src.includes("skeleton-hand-edit") ||
        src.includes("living-model") ||
        src.includes("SkeletonHandEditPane") ||
        src.includes("getSharedDocumentQueuedSeq")
      ) {
        offending.push(relPath);
      }
    }
    expect(offending).toEqual([]);
    expect("getSharedDocumentQueuedSeq" in useSharedDocModule).toBe(false);

    const loopSrc = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    expect(loopSrc).toContain("flowProgressRawFromAutosavePayload");
    expect(loopSrc).toContain("sentenceRecordsFromAutosavePayload");
    expect(loopSrc).not.toContain("@/lib/skeleton/living-model");

    const dockSrc = readFileSync("components/skeleton/skeleton-dock.tsx", "utf8");
    expect(dockSrc).toContain("isPaperPastDrafting");
    expect(dockSrc).not.toContain("@/lib/skeleton/living-model");
  });

  it("relocates flowProgressRawFromAutosavePayload to lib/skeleton/sections.ts", () => {
    const fn = (
      skeletonSections as unknown as {
        flowProgressRawFromAutosavePayload?: (payload: {
          drafts?:
            | {
                fieldKey?: string | null;
                field_key?: string | null;
                text?: string | null;
                draft_text?: string | null;
              }[]
            | null;
        } | null) => string | null;
      }
    ).flowProgressRawFromAutosavePayload;
    expect(typeof fn).toBe("function");

    const progressJson = JSON.stringify({ v: 1, resolved: { f1: "fixed" } });
    expect(
      fn!({
        drafts: [
          { fieldKey: "draft:intro", text: "One concise intro sentence." },
          { fieldKey: "flow_checks", text: `  ${progressJson}  ` },
        ],
      }),
    ).toBe(progressJson);
    expect(
      fn!({
        drafts: [{ field_key: "flow_checks", draft_text: progressJson }],
      }),
    ).toBe(progressJson);
    expect(fn!({ drafts: [{ fieldKey: "flow_checks", text: "   " }] })).toBeNull();
    expect(fn!(null)).toBeNull();
  });

  it("relocates isPaperPastDrafting to lib/skeleton/sections.ts", () => {
    const fn = (
      skeletonSections as unknown as {
        isPaperPastDrafting?: (input: {
          paperStage?: number | null;
          resumeScreen?: string | null;
          flowProgressRaw?: string | null;
          drafts?: Record<string, string> | null;
          sentenceRecords?: Record<
            string,
            { id: string; text: string; order: number; sourceIdeaIds: string[] }[]
          > | null;
        }) => boolean;
      }
    ).isPaperPastDrafting;
    expect(typeof fn).toBe("function");

    expect(
      fn!({
        paperStage: 2,
        resumeScreen: "flow_checks",
        flowProgressRaw: JSON.stringify({ v: 1, resolved: { f1: "fixed" } }),
        drafts: { intro: "Opening line." },
        sentenceRecords: {},
      }),
    ).toBe(true);
    expect(fn!({ paperStage: 6, resumeScreen: null })).toBe(true);
    expect(
      fn!({
        paperStage: 2,
        resumeScreen: "ready",
        flowProgressRaw: null,
        drafts: { body: "Saved prose line." },
        sentenceRecords: {},
      }),
    ).toBe(true);
    expect(
      fn!({
        paperStage: 2,
        resumeScreen: "ready",
        flowProgressRaw: null,
        drafts: {},
        sentenceRecords: {},
      }),
    ).toBe(false);
  });

  it("relocates sentenceRecordsFromAutosavePayload to lib/skeleton/sections.ts with sibling link stripping", () => {
    const fn = (
      skeletonSections as unknown as {
        sentenceRecordsFromAutosavePayload?: (payload: {
          sentenceRecords?: Record<
            string,
            { id: string; text: string; order: number; sourceIdeaIds: string[] }[]
          > | null;
          drafts?:
            | {
                fieldKey?: string | null;
                field_key?: string | null;
                text?: string | null;
                draft_text?: string | null;
                updatedAt?: string | null;
                updated_at?: string | null;
              }[]
            | null;
        } | null) => Record<
          string,
          { id: string; text: string; order: number; sourceIdeaIds: string[] }[]
        >;
      }
    ).sentenceRecordsFromAutosavePayload;
    expect(typeof fn).toBe("function");

    const siblingRaw = encodeSectionSentenceStore({
      v: 1,
      sentences: [
        { id: "s0", text: "First sentence.", order: 0, sourceIdeaIds: ["body:0"] },
        { id: "s1", text: "Second sentence.", order: 1, sourceIdeaIds: ["body:0"] },
      ],
    });

    // Sibling-only payload strips untrusted links to [].
    const stripped = fn!({
      sentenceRecords: {},
      drafts: [{ fieldKey: "draft:body:sentences", text: siblingRaw }],
    });
    expect(stripped.body?.map((rec) => rec.sourceIdeaIds)).toEqual([[], []]);

    // Trusted server sentenceRecords retain their matched id links while sibling-only rows stay [].
    const merged = fn!({
      sentenceRecords: {
        body: [
          { id: "s0", text: "First sentence.", order: 0, sourceIdeaIds: ["body:0"] },
        ],
      },
      drafts: [{ fieldKey: "draft:body:sentences", text: siblingRaw }],
    });
    expect(merged.body?.map((rec) => rec.sourceIdeaIds)).toEqual([["body:0"], []]);
  });
});

describe("draft-sentences-store helpers and sibling-store trust rules", () => {
  const S0_ID = "8715d0a4-9318-4c3c-a52f-59bb74a8e38f";
  const S1_ID = "3f766a03-be41-4d41-9cd8-a33d4d03ecac";
  const S2_ID = "f9b67aec-8e61-4a32-94bb-eddfa36a4efe";

  const S0_TEXT = "First body sentence from the older store.";
  const S1_TEXT = "Second body sentence from the older store.";
  const S2_TEXT = "Third body sentence written at 07:40Z.";
  const BASE_PROSE = `${S0_TEXT} ${S1_TEXT} ${S2_TEXT}`;
  const ADDED_TEXT = "Fourth sentence hand-added in the Skeleton.";
  const PROSE_WITH_ADDED = `${BASE_PROSE} ${ADDED_TEXT}`;

  const SIBLING_RAW = encodeSectionSentenceStore({
    v: 1,
    sentences: [
      { id: S0_ID, text: S0_TEXT, order: 0, sourceIdeaIds: ["body:0"] },
      { id: S1_ID, text: S1_TEXT, order: 1, sourceIdeaIds: ["body:0"] },
      { id: S2_ID, text: S2_TEXT, order: 2, sourceIdeaIds: ["body:0"] },
    ],
  });

  it("maps zero, one, and many source idea ids via draftSentenceRowsFromStore and sentenceRecordsBySectionFromDbRows", () => {
    const step1 = nextSentenceStoreForSectionSave({
      existingStoreRaw: null,
      proseBeforeSave: "",
      sentenceCommit: {
        text: "This paper looks at one project I led.",
        sourceIdeaIds: [],
      },
      fullPlainText: "This paper looks at one project I led.",
    });
    const step2 = nextSentenceStoreForSectionSave({
      existingStoreRaw: JSON.stringify(step1),
      proseBeforeSave: "This paper looks at one project I led.",
      sentenceCommit: {
        text: "The principle I return to most is fairness.",
        sourceIdeaIds: ["ethics:0"],
      },
      fullPlainText:
        "This paper looks at one project I led. The principle I return to most is fairness.",
    });
    const step3 = nextSentenceStoreForSectionSave({
      existingStoreRaw: JSON.stringify(step2),
      proseBeforeSave:
        "This paper looks at one project I led. The principle I return to most is fairness.",
      sentenceCommit: {
        text: "Honesty and respect guide every shift.",
        sourceIdeaIds: ["ethics:1", "ethics:2"],
      },
      fullPlainText:
        "This paper looks at one project I led. The principle I return to most is fairness. Honesty and respect guide every shift.",
    });

    const dbRows: PaperDraftSentenceDbRow[] = draftSentenceRowsFromStore({
      paperId: "paper-1",
      userId: "user-1",
      sectionKey: "ethics",
      store: step3,
      now: "2026-12-10T12:00:00.000Z",
    });

    expect(dbRows).toHaveLength(3);
    expect(dbRows[0]?.source_idea_ids).toEqual([]);
    expect(dbRows[1]?.source_idea_ids).toEqual(["ethics:0"]);
    expect(dbRows[2]?.source_idea_ids).toEqual(["ethics:1", "ethics:2"]);
    expect(dbRows.map((row) => row.position)).toEqual([0, 1, 2]);

    const grouped = sentenceRecordsBySectionFromDbRows(dbRows);
    expect(grouped.ethics?.map((rec) => rec.sourceIdeaIds)).toEqual([
      [],
      ["ethics:0"],
      ["ethics:1", "ethics:2"],
    ]);
  });

  it("degrades gracefully when migration 0018 table is absent via isMissingDraftSentencesTableError", async () => {
    const missingErr = {
      code: "42P01",
      message: 'relation "public.paper_draft_sentences" does not exist',
    };
    expect(isMissingDraftSentencesTableError(missingErr)).toBe(true);
    expect(
      isMissingDraftSentencesTableError({
        code: "PGRST205",
        message: "Could not locate table public.paper_draft_sentences in the schema cache",
      }),
    ).toBe(true);

    const fakeSupabaseMissing = {
      from: () => ({
        upsert: async () => ({ error: missingErr }),
        select: () => ({
          eq: () => ({
            eq: () => ({
              order: async () => ({ data: null, error: missingErr }),
            }),
          }),
        }),
        delete: () => ({
          eq: () => ({
            eq: () => ({
              eq: async () => ({ error: missingErr }),
            }),
          }),
        }),
      }),
    };

    const syncRes = await syncSectionDraftSentences(fakeSupabaseMissing, {
      paperId: "p-1",
      userId: "u-1",
      sectionKey: "ethics",
      store: {
        v: 1,
        sentences: [{ id: "s1", text: "Hello.", order: 0, sourceIdeaIds: ["ethics:0"] }],
      },
      now: "2026-12-10T12:00:00.000Z",
    });
    expect(syncRes).toEqual({ ok: false, degraded: true });

    const loaded = await loadPaperDraftSentences(fakeSupabaseMissing, {
      paperId: "p-1",
      userId: "u-1",
    });
    expect(loaded).toEqual({});
  });

  it("strips untrusted sibling-store links on save and trusts table links by sentence id match", () => {
    // Sibling-only hand-add save yields empty source_idea_ids on all 4 rows.
    const sanitizedOnly = resolveExistingSectionStoreRaw({
      tableRecords: undefined,
      siblingRaw: SIBLING_RAW,
    });
    const nextStore = nextSentenceStoreForSectionSave({
      existingStoreRaw: sanitizedOnly,
      proseBeforeSave: BASE_PROSE,
      fullPlainText: PROSE_WITH_ADDED,
    });
    const dbRows = draftSentenceRowsFromStore({
      paperId: "4e17096c-7104-4b65-a0a1-aa64de686f81",
      userId: "qa-user",
      sectionKey: "body",
      store: nextStore,
      now: "2026-12-11T10:00:00.000Z",
    });
    expect(dbRows).toHaveLength(4);
    expect(dbRows.map((row) => row.source_idea_ids)).toEqual([[], [], [], []]);

    // Table links by sentence id match stay trusted while sibling-only sentences get [].
    const trustedTableRows = sentenceRecordsBySectionFromDbRows([
      {
        section_key: "body",
        sentence_id: S0_ID,
        position: 0,
        sentence_text: S0_TEXT,
        source_idea_ids: ["body:0"],
      },
    ]);
    const existingStoreRaw = resolveExistingSectionStoreRaw({
      tableRecords: trustedTableRows.body,
      siblingRaw: SIBLING_RAW,
    });
    const editedProse = `First body sentence tightened in place. ${S1_TEXT} ${S2_TEXT} ${ADDED_TEXT}`;
    const afterEditAndAdd = nextSentenceStoreForSectionSave({
      existingStoreRaw,
      proseBeforeSave: BASE_PROSE,
      fullPlainText: editedProse,
    });
    expect(afterEditAndAdd.sentences).toHaveLength(4);
    expect(afterEditAndAdd.sentences[0]?.id).toBe(S0_ID);
    expect(afterEditAndAdd.sentences[0]?.sourceIdeaIds).toEqual(["body:0"]);
    expect(afterEditAndAdd.sentences[1]?.sourceIdeaIds).toEqual([]);
    expect(afterEditAndAdd.sentences[2]?.sourceIdeaIds).toEqual([]);
    expect(afterEditAndAdd.sentences[3]?.sourceIdeaIds).toEqual([]);

    const merged = mergeAutosaveSentenceRecords({
      tableSentences: trustedTableRows,
      autosaveRows: [
        {
          field_key: "draft:body:sentences",
          draft_text: SIBLING_RAW,
          updated_at: "2026-12-11T07:40:31.591Z",
        },
      ],
    });
    expect(merged.body?.map((rec) => rec.sourceIdeaIds)).toEqual([["body:0"], [], []]);
  });

  it("chains serial drafting commits through paper_draft_sentences and preserves fresh commit links", async () => {
    const dbTable = new Map<string, PaperDraftSentenceDbRow>();
    const fakeSupabase = {
      from: () => ({
        upsert: async (rows: PaperDraftSentenceDbRow[]) => {
          for (const row of rows) {
            dbTable.set(`${row.paper_id}:${row.section_key}:${row.sentence_id}`, row);
          }
          return { error: null };
        },
        select: () => ({
          eq: (_c1: string, pId: string) => ({
            eq: (_c2: string, uId: string) => ({
              eq: async (_c3: string, sKey: string) => ({
                data: [...dbTable.values()]
                  .filter((r) => r.paper_id === pId && r.user_id === uId && r.section_key === sKey)
                  .map((r) => ({ sentence_id: r.sentence_id })),
                error: null,
              }),
              order: async () => ({
                data: [...dbTable.values()]
                  .filter((r) => r.paper_id === pId && r.user_id === uId)
                  .sort((a, b) => a.position - b.position),
                error: null,
              }),
            }),
          }),
        }),
        delete: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                in: async () => ({ error: null }),
              }),
            }),
          }),
        }),
      }),
    };

    let savedProse = "";
    let storedRaw: string | null = null;
    const committedBySection: Record<string, string[]> = {};

    const queue = createSerialSentenceSaveQueue({
      getSentences: (secKey) => committedBySection[secKey] ?? [],
      setSentences: (secKey, sentences) => {
        committedBySection[secKey] = sentences;
      },
      persist: async (request) => {
        const fullPlainText = request.nextSentences.join(" ");
        const store = nextSentenceStoreForSectionSave({
          existingStoreRaw: storedRaw,
          proseBeforeSave: savedProse,
          sentenceCommit: { text: request.sentence, sourceIdeaIds: request.sourceIdeaIds },
          fullPlainText,
        });
        savedProse = fullPlainText;
        storedRaw = sentenceAutosaveRow(request.sectionKey, store).draftText;
        const sync = await syncSectionDraftSentences(fakeSupabase, {
          paperId: "paper-chain",
          userId: "user-chain",
          sectionKey: request.sectionKey,
          store,
          now: "2026-12-10T12:00:00.000Z",
        });
        return sync.ok;
      },
    });

    await queue.enqueue("ethics", "The principle I return to most is fairness.", ["ethics:0"]);
    await queue.enqueue("ethics", "Honesty and respect guide every shift.", [
      "ethics:1",
      "ethics:2",
    ]);

    const storedRows = [...dbTable.values()].sort((a, b) => a.position - b.position);
    expect(storedRows).toHaveLength(2);
    expect(storedRows[0]?.source_idea_ids).toEqual(["ethics:0"]);
    expect(storedRows[1]?.source_idea_ids).toEqual(["ethics:1", "ethics:2"]);

    const loaded = await loadPaperDraftSentences(fakeSupabase, {
      paperId: "paper-chain",
      userId: "user-chain",
    });
    const merged = mergeAutosaveSentenceRecords({
      tableSentences: loaded,
      autosaveRows: [],
    });
    expect(merged.ethics?.map((rec) => rec.sourceIdeaIds)).toEqual([
      ["ethics:0"],
      ["ethics:1", "ethics:2"],
    ]);
  });
});

describe("migration 0018 draft sentences table stays owner-scoped", () => {
  it("defines migration 0018 with owner-scoped RLS and safe grants", () => {
    const sql = readFileSync("supabase/migrations/0018_draft_sentences.sql", "utf8");
    expect(sql).toContain("create table if not exists public.paper_draft_sentences");
    expect(sql).toContain("source_idea_ids text[] not null default '{}'::text[]");
    expect(sql).toContain("enable row level security");
    expect(sql).toContain("auth.uid() = user_id");
    expect(sql).toContain("p.id = paper_id and p.user_id = auth.uid()");
    expect(sql).toContain("revoke all on table public.paper_draft_sentences from anon");
    expect(sql).toContain("grant select, insert, update, delete on table public.paper_draft_sentences to authenticated, service_role");
  });
});
