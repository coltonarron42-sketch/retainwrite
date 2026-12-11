import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sourceIdeaIdsForCoachingCommit } from "@/lib/drafting/coaching-sentence-meta";
import { lockedNotesPreservedAcrossSave } from "@/lib/drafting/locked-notes-preserve";
import { createSerialSentenceSaveQueue } from "@/lib/drafting/serial-section-sentence-save";
import {
  nextSentenceStoreForSectionSave,
  reconcileSentenceStoreWithPlainText,
  sentenceAutosaveRow,
} from "@/lib/papers/section-sentence-save";
import {
  DURABLE_IDEA_LINKS_SINCE,
  encodeSectionSentenceStore,
} from "@/lib/papers/sentence-records";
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
import {
  buildLivingSections,
  compareIdeasDisplay,
  flowProgressRawFromAutosavePayload,
  isPaperPastDrafting,
  LABEL_NO_IDEAS,
  LABEL_VIEW_IDEAS,
  sentenceRecordsFromAutosavePayload,
  viewIdeasLabel,
} from "@/lib/skeleton/living-model";
import {
  afterSaveNav,
  openAddNav,
  openCompareNav,
  openEditNav,
  OVERVIEW_NAV,
  selectSentenceNav,
  stepBackNav,
  toggleSectionNav,
} from "@/lib/skeleton/living-nav";
import type { PaperSection } from "@/lib/skeleton/sections";

const SAMPLE_SECTIONS: PaperSection[] = [
  {
    id: "intro",
    kicker: null,
    title: "introduction",
    group: "intro",
    sectionKey: "intro",
    completed: true,
    preview: [],
    notes: ["Hook about one project I led", "Thesis tying theories and principles"],
  },
  {
    id: "ethics",
    kicker: null,
    title: "ethical principles that guide decisions as a leader",
    group: "body",
    sectionKey: "ethics",
    completed: true,
    preview: [],
    notes: [
      "Fairness: the same rules apply to everyone",
      "Honesty: I told my manager about the miscount the same day",
      "Respect for people's time off",
    ],
  },
  {
    id: "conclusion",
    kicker: null,
    title: "conclusion",
    group: "conclusion",
    sectionKey: "conclusion",
    completed: true,
    preview: [],
    notes: ["Back to that first closing shift", "Keep asking, keep improving"],
  },
  {
    id: "extra",
    kicker: null,
    title: "appendix",
    group: "body",
    sectionKey: "extra",
    completed: false,
    preview: [],
    notes: [],
  },
];

describe("Living Skeleton sentence-idea link persistence", () => {
  it("records zero, one, and many source idea ids per sentence without deleting ideas", () => {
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

    const dbRows = draftSentenceRowsFromStore({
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
    expect(dbRows.map((r) => r.position)).toEqual([0, 1, 2]);

    const grouped = sentenceRecordsBySectionFromDbRows(dbRows);
    expect(grouped.ethics?.map((r) => r.sourceIdeaIds)).toEqual([
      [],
      ["ethics:0"],
      ["ethics:1", "ethics:2"],
    ]);

    const models = buildLivingSections({
      sections: SAMPLE_SECTIONS,
      drafts: {
        ethics:
          "This paper looks at one project I led. The principle I return to most is fairness. Honesty and respect guide every shift.",
      },
      sentenceRecords: grouped,
    });
    const ethics = models[1]!;
    expect(ethics.progress).toBe("drafted");
    expect(ethics.ideas).toHaveLength(3);
    expect(ethics.remainingIdeas).toHaveLength(0);
    expect(ethics.sentences[0]?.linkedIdeas).toEqual([]);
    expect(ethics.sentences[1]?.linkedIdeas.map((i) => i.id)).toEqual(["ethics:0"]);
    expect(ethics.sentences[2]?.linkedIdeas.map((i) => i.id)).toEqual(["ethics:1", "ethics:2"]);

    const beforeRows = [
      {
        key: "ethics",
        title: "ethical principles",
        kind: "body",
        status: "confirmed",
        lockedNotes: [...SAMPLE_SECTIONS[1]!.notes!],
      },
    ];
    expect(lockedNotesPreservedAcrossSave(beforeRows, beforeRows)).toBe(true);
  });

  it("keeps shifted source idea links intact when adding a sentence and editing in place", () => {
    const initial = nextSentenceStoreForSectionSave({
      existingStoreRaw: null,
      proseBeforeSave: "",
      sentenceCommit: { text: "First sentence.", sourceIdeaIds: ["ethics:0"] },
      fullPlainText: "First sentence.",
    });
    const two = nextSentenceStoreForSectionSave({
      existingStoreRaw: JSON.stringify(initial),
      proseBeforeSave: "First sentence.",
      sentenceCommit: { text: "Second sentence.", sourceIdeaIds: ["ethics:1"] },
      fullPlainText: "First sentence. Second sentence.",
    });

    const afterInsert = reconcileSentenceStoreWithPlainText(
      two,
      "Inserted opener. First sentence. Second sentence.",
    );
    expect(afterInsert.sentences.map((s) => s.sourceIdeaIds)).toEqual([
      [],
      ["ethics:0"],
      ["ethics:1"],
    ]);

    const afterEdit = reconcileSentenceStoreWithPlainText(
      afterInsert,
      "Inserted opener. First sentence tightened. Second sentence.",
    );
    expect(afterEdit.sentences.map((s) => s.sourceIdeaIds)).toEqual([
      [],
      ["ethics:0"],
      ["ethics:1"],
    ]);
  });

  it("degrades gracefully when migration 0018 table does not exist yet", async () => {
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

  it("chains serial drafting commit through autosave store to paper_draft_sentences and back into View ideas", async () => {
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

    const lockedRows = [
      {
        key: "ethics",
        title: "ethical principles that guide decisions as a leader",
        kind: "body",
        status: "confirmed",
        lockedNotes: [...SAMPLE_SECTIONS[1]!.notes!],
      },
    ];
    let savedProse = "";
    let storedRaw: string | null = null;
    const committedBySection: Record<string, string[]> = {};

    const queue = createSerialSentenceSaveQueue({
      getSentences: (secKey) => committedBySection[secKey] ?? [],
      setSentences: (secKey, sentences) => {
        committedBySection[secKey] = sentences;
      },
      persist: async (request) => {
        const sourceIdeaIds = request.sourceIdeaIds.length
          ? request.sourceIdeaIds
          : sourceIdeaIdsForCoachingCommit(lockedRows, request.sectionKey, request.proseBefore);
        const fullPlainText = request.nextSentences.join(" ");
        const store = nextSentenceStoreForSectionSave({
          existingStoreRaw: storedRaw,
          proseBeforeSave: savedProse,
          sentenceCommit: { text: request.sentence, sourceIdeaIds },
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

    await queue.enqueue("ethics", "The principle I return to most is fairness.", []);
    await queue.enqueue(
      "ethics",
      "Honesty and respect guide every shift.",
      ["ethics:1", "ethics:2"],
    );

    const storedRows = [...dbTable.values()].sort((a, b) => a.position - b.position);
    expect(storedRows).toHaveLength(2);
    expect(storedRows[0]?.source_idea_ids).toEqual(["ethics:0"]);
    expect(storedRows[1]?.source_idea_ids).toEqual(["ethics:1", "ethics:2"]);

    const loaded = await loadPaperDraftSentences(fakeSupabase, {
      paperId: "paper-chain",
      userId: "user-chain",
    });
    const fromPayload = sentenceRecordsFromAutosavePayload({
      sentenceRecords: loaded,
      drafts: [{ fieldKey: "draft:ethics", text: savedProse }],
    });

    const models = buildLivingSections({
      sections: SAMPLE_SECTIONS,
      drafts: { ethics: savedProse, intro: "Legacy sentence with no stored link." },
      sentenceRecords: fromPayload,
    });

    expect(models[1]?.sentences[0]?.linkedIdeas.map((i) => i.text)).toEqual([
      "Fairness: the same rules apply to everyone",
    ]);
    expect(models[1]?.sentences[1]?.linkedIdeas.map((i) => i.text)).toEqual([
      "Honesty: I told my manager about the miscount the same day",
      "Respect for people's time off",
    ]);
    expect(compareIdeasDisplay(models[0]!.sentences[0]!.linkedIdeas).emptyLabel).toBe("No ideas");

    const fromSiblingStore = sentenceRecordsFromAutosavePayload({
      sentenceRecords: {},
      drafts: [{ fieldKey: "draft:ethics:sentences", text: storedRaw }],
    });
    expect(fromSiblingStore.ethics?.map((r) => r.sourceIdeaIds)).toEqual([
      ["ethics:0"],
      ["ethics:1", "ethics:2"],
    ]);
  });
});

describe("Living Skeleton legacy fallback and compare model", () => {
  it("derives legacy plain-text sentences with no links and shows exact No ideas", () => {
    const models = buildLivingSections({
      sections: SAMPLE_SECTIONS,
      drafts: {
        intro: "Legacy sentence one. Legacy sentence two.",
      },
      sentenceRecords: {},
    });
    const intro = models[0]!;
    expect(intro.progress).toBe("drafted");
    expect(intro.sentences).toHaveLength(2);
    expect(intro.sentences[0]?.sourceIdeaIds).toEqual([]);
    expect(intro.sentences[0]?.linkedIdeas).toEqual([]);

    const compare = compareIdeasDisplay(intro.sentences[0]!.linkedIdeas);
    expect(compare).toEqual({
      hasIdeas: false,
      emptyLabel: LABEL_NO_IDEAS,
      ideas: [],
    });
    expect(LABEL_NO_IDEAS).toBe("No ideas");
    expect(viewIdeasLabel(0)).toBe(LABEL_VIEW_IDEAS);
    expect(viewIdeasLabel(1)).toBe(LABEL_VIEW_IDEAS);
    expect(viewIdeasLabel(4)).toBe(LABEL_VIEW_IDEAS);
  });

  it("tracks all four section progress states cleanly", () => {
    const models = buildLivingSections({
      sections: SAMPLE_SECTIONS,
      drafts: {
        intro: "Hook sentence. Thesis sentence.",
        ethics: "Fairness matters.",
      },
      sentenceRecords: {
        intro: [
          { id: "i0", text: "Hook sentence.", order: 0, sourceIdeaIds: ["intro:0"] },
          { id: "i1", text: "Thesis sentence.", order: 1, sourceIdeaIds: ["intro:1"] },
        ],
        ethics: [{ id: "e0", text: "Fairness matters.", order: 0, sourceIdeaIds: ["ethics:0"] }],
      },
    });
    expect(models.map((m) => m.progress)).toEqual(["drafted", "partial", "ideas_only", "empty"]);
    expect(models[1]?.remainingIdeas.map((i) => i.id)).toEqual(["ethics:1", "ethics:2"]);
    expect(models[2]?.canExpand).toBe(true);
    expect(models[3]?.canExpand).toBe(false);
  });

  it("shows legacy sentences and drafted check status for a past-drafting paper without table rows", () => {
    const flowPayload = {
      drafts: [
        { fieldKey: "draft:intro", text: "One concise legacy intro sentence." },
        { fieldKey: "draft:ethics", text: "One legacy ethics sentence covering my principles." },
        { fieldKey: "draft:conclusion", text: "One closing legacy sentence." },
        { fieldKey: "flow_checks", text: JSON.stringify({ v: 1, resolved: { f1: "fixed" } }) },
      ],
      sentenceRecords: {},
    };
    const flowRaw = flowProgressRawFromAutosavePayload(flowPayload);
    expect(flowRaw).toBeTruthy();

    const drafts = {
      intro: "One concise legacy intro sentence.",
      ethics: "One legacy ethics sentence covering my principles.",
      conclusion: "One closing legacy sentence.",
    };
    const pastDrafting = isPaperPastDrafting({
      paperStage: 2,
      resumeScreen: "flow_checks",
      flowProgressRaw: flowRaw,
      drafts,
      sentenceRecords: {},
    });
    expect(pastDrafting).toBe(true);

    // A stage-2 ready paper with no saved drafts yet is not past drafting.
    expect(
      isPaperPastDrafting({
        paperStage: 2,
        resumeScreen: "ready",
        flowProgressRaw: null,
        drafts: {},
        sentenceRecords: {},
      }),
    ).toBe(false);

    const models = buildLivingSections({
      sections: SAMPLE_SECTIONS.slice(0, 3),
      drafts,
      sentenceRecords: {},
      pastDrafting,
    });
    expect(models.map((m) => m.progress)).toEqual(["drafted", "drafted", "drafted"]);
    expect(models.every((m) => m.sentences.length === 1)).toBe(true);
    expect(models.every((m) => m.remainingIdeas.length === 0)).toBe(true);
    for (const model of models) {
      expect(model.sentences[0]?.sourceIdeaIds).toEqual([]);
      expect(model.sentences[0]?.linkedIdeas).toEqual([]);
      expect(compareIdeasDisplay(model.sentences[0]!.linkedIdeas)).toEqual({
        hasIdeas: false,
        emptyLabel: LABEL_NO_IDEAS,
        ideas: [],
      });
    }
  });

  it("records only the active locked idea per sentence and empty when past locked ideas or unlinked", () => {
    const oneIdeaSection = [
      {
        key: "intro",
        title: "Introduction",
        kind: "intro",
        status: "confirmed",
        lockedNotes: ["Single thesis idea"],
      },
      {
        key: "ethics",
        title: "Ethics",
        kind: "body",
        status: "confirmed",
        lockedNotes: ["Fairness rules", "Honesty with manager"],
      },
      {
        key: "blank",
        title: "Blank",
        kind: "body",
        status: "confirmed",
        lockedNotes: [],
        ideas: [],
      },
      {
        key: "conclusion",
        title: "Conclusion",
        kind: "conclusion",
        status: "confirmed",
        lockedNotes: ["Wrap up takeaway"],
      },
    ];

    // Single-idea section: sentence 1 gets intro:0; sentences 2 and 3 get [].
    expect(sourceIdeaIdsForCoachingCommit(oneIdeaSection, "intro", "")).toEqual(["intro:0"]);
    expect(sourceIdeaIdsForCoachingCommit(oneIdeaSection, "intro", "My opening claim.")).toEqual([]);
    expect(
      sourceIdeaIdsForCoachingCommit(oneIdeaSection, "intro", "My opening claim. A second sentence."),
    ).toEqual([]);

    // Paraphrased first sentence still advances sentence 2 to ethics:1, then sentence 3 gets [].
    expect(sourceIdeaIdsForCoachingCommit(oneIdeaSection, "ethics", "")).toEqual(["ethics:0"]);
    expect(
      sourceIdeaIdsForCoachingCommit(oneIdeaSection, "ethics", "Treating people equally matters."),
    ).toEqual(["ethics:1"]);
    expect(
      sourceIdeaIdsForCoachingCommit(
        oneIdeaSection,
        "ethics",
        "Treating people equally matters. I spoke up right away.",
      ),
    ).toEqual([]);

    // Zero locked ideas never fabricates a section idea id.
    expect(sourceIdeaIdsForCoachingCommit(oneIdeaSection, "blank", "")).toEqual([]);

    // Conclusion with 1 locked idea never fabricates a second fallback idea id.
    expect(sourceIdeaIdsForCoachingCommit(oneIdeaSection, "conclusion", "")).toEqual(["conclusion:0"]);
    expect(sourceIdeaIdsForCoachingCommit(oneIdeaSection, "conclusion", "First closing line.")).toEqual([]);
  });

  it("resolves two sentences in one section strictly to their own recorded ids or No ideas", () => {
    const models = buildLivingSections({
      sections: SAMPLE_SECTIONS,
      drafts: {
        ethics: "First sentence on honesty. Second sentence with no linked idea.",
      },
      sentenceRecords: {
        ethics: [
          {
            id: "e-a",
            text: "First sentence on honesty.",
            order: 0,
            sourceIdeaIds: ["ethics:1"],
          },
          {
            id: "e-b",
            text: "Second sentence with no linked idea.",
            order: 1,
            sourceIdeaIds: [],
          },
        ],
      },
    });
    const ethics = models[1]!;
    expect(ethics.sentences).toHaveLength(2);
    expect(ethics.sentences[0]?.linkedIdeas.map((i) => i.id)).toEqual(["ethics:1"]);
    expect(ethics.sentences[1]?.linkedIdeas).toEqual([]);
    expect(compareIdeasDisplay(ethics.sentences[0]!.linkedIdeas).ideas.map((i) => i.text)).toEqual([
      "Honesty: I told my manager about the miscount the same day",
    ]);
    expect(compareIdeasDisplay(ethics.sentences[1]!.linkedIdeas)).toEqual({
      hasIdeas: false,
      emptyLabel: LABEL_NO_IDEAS,
      ideas: [],
    });
  });

  it("clears pre-#386 sibling-store positional ids to No ideas while fresh post-#386 sentences keep their matched idea", () => {
    const legacySiblingRaw = JSON.stringify({
      v: 1,
      sentences: [
        {
          id: "legacy-intro-0",
          text: "Legacy sentence written before Living Skeleton.",
          order: 0,
          sourceIdeaIds: ["intro:0"],
        },
      ],
    });

    const freshStore = nextSentenceStoreForSectionSave({
      existingStoreRaw: null,
      proseBeforeSave: "",
      sentenceCommit: {
        text: "The principle I return to most is fairness.",
        sourceIdeaIds: ["ethics:0"],
      },
      fullPlainText: "The principle I return to most is fairness.",
      now: "2026-12-11T09:00:00.000Z",
    });

    const merged = mergeAutosaveSentenceRecords({
      tableSentences: sentenceRecordsBySectionFromDbRows([
        {
          section_key: "ethics",
          sentence_id: freshStore.sentences[0]!.id,
          position: 0,
          sentence_text: freshStore.sentences[0]!.text,
          source_idea_ids: freshStore.sentences[0]!.sourceIdeaIds,
          created_at: "2026-12-11T09:00:00.000Z",
        },
      ]),
      autosaveRows: [
        {
          field_key: "draft:intro:sentences",
          draft_text: legacySiblingRaw,
          updated_at: "2026-12-10T22:00:00.000Z",
        },
      ],
    });

    expect(merged.intro?.[0]?.sourceIdeaIds).toEqual([]);
    expect(merged.ethics?.[0]?.sourceIdeaIds).toEqual(["ethics:0"]);

    const models = buildLivingSections({
      sections: SAMPLE_SECTIONS,
      drafts: {
        intro: "Legacy sentence written before Living Skeleton.",
        ethics: "The principle I return to most is fairness.",
      },
      sentenceRecords: merged,
    });

    expect(models[0]?.sentences[0]?.linkedIdeas).toEqual([]);
    expect(compareIdeasDisplay(models[0]!.sentences[0]!.linkedIdeas)).toEqual({
      hasIdeas: false,
      emptyLabel: LABEL_NO_IDEAS,
      ideas: [],
    });
    expect(models[1]?.sentences[0]?.linkedIdeas.map((item) => item.text)).toEqual([
      "Fairness: the same rules apply to everyone",
    ]);

    // Pre-#386 sibling row without updatedAt in client payload also clears to No ideas.
    const clientFallback = sentenceRecordsFromAutosavePayload({
      sentenceRecords: {},
      drafts: [{ fieldKey: "draft:intro:sentences", text: legacySiblingRaw }],
    });
    expect(clientFallback.intro?.[0]?.sourceIdeaIds).toEqual([]);

    // Pre-#386 paper_draft_sentences row (created_at before cutoff) clears to No ideas.
    const preCutoffDb = sentenceRecordsBySectionFromDbRows([
      {
        section_key: "intro",
        sentence_id: "old-row-0",
        position: 0,
        sentence_text: "Legacy sentence written before Living Skeleton.",
        source_idea_ids: ["intro:0"],
        created_at: "2026-12-10T23:59:59.000Z",
      },
    ]);
    expect(preCutoffDb.intro?.[0]?.sourceIdeaIds).toEqual([]);
    expect(DURABLE_IDEA_LINKS_SINCE).toBe("2026-12-11T07:35:06.000Z");
  });

  it("does not copy pre-#386 sibling positional links into paper_draft_sentences on later edit or append", () => {
    const legacySiblingRaw = encodeSectionSentenceStore({
      v: 1,
      sentences: [
        {
          id: "legacy-ethics-0",
          text: "Legacy ethics sentence.",
          order: 0,
          sourceIdeaIds: ["ethics:0"],
        },
      ],
    });

    const sanitizedRaw = resolveExistingSectionStoreRaw({
      tableRecords: undefined,
      siblingRaw: legacySiblingRaw,
      siblingUpdatedAt: "2026-12-10T18:30:00.000Z",
    });

    // Editing the legacy sentence keeps its id without carrying over the pre-#386 positional link.
    const afterHandEdit = nextSentenceStoreForSectionSave({
      existingStoreRaw: sanitizedRaw,
      proseBeforeSave: "Legacy ethics sentence.",
      fullPlainText: "Legacy ethics sentence tightened.",
      now: "2026-12-11T09:15:00.000Z",
    });
    expect(afterHandEdit.sentences[0]?.id).toBe("legacy-ethics-0");
    expect(afterHandEdit.sentences[0]?.sourceIdeaIds).toEqual([]);

    // Appending a freshly drafted sentence after a legacy sentence links only the new sentence.
    const afterFreshAppend = nextSentenceStoreForSectionSave({
      existingStoreRaw: sanitizedRaw,
      proseBeforeSave: "Legacy ethics sentence.",
      sentenceCommit: {
        text: "Honesty matters on every shift.",
        sourceIdeaIds: ["ethics:1"],
      },
      fullPlainText: "Legacy ethics sentence. Honesty matters on every shift.",
      now: "2026-12-11T09:20:00.000Z",
    });
    expect(afterFreshAppend.sentences[0]?.sourceIdeaIds).toEqual([]);
    expect(afterFreshAppend.sentences[1]?.sourceIdeaIds).toEqual(["ethics:1"]);
    expect(afterFreshAppend.sentences[1]?.savedAt).toBe("2026-12-11T09:20:00.000Z");

    const models = buildLivingSections({
      sections: SAMPLE_SECTIONS,
      drafts: { ethics: "Legacy ethics sentence. Honesty matters on every shift." },
      sentenceRecords: { ethics: afterFreshAppend.sentences },
    });
    expect(compareIdeasDisplay(models[1]!.sentences[0]!.linkedIdeas).emptyLabel).toBe("No ideas");
    expect(models[1]?.sentences[1]?.linkedIdeas.map((item) => item.text)).toEqual([
      "Honesty: I told my manager about the miscount the same day",
    ]);
  });
});

describe("Living Skeleton navigation state machine", () => {
  it("enforces accordion open, Escape step-back, and Save returning to overview", () => {
    const blocked = toggleSectionNav(OVERVIEW_NAV, "extra", false);
    expect(blocked).toEqual(OVERVIEW_NAV);

    const openA = toggleSectionNav(OVERVIEW_NAV, "intro", true);
    expect(openA).toEqual({ screen: "section", sectionId: "intro" });

    const openB = toggleSectionNav(openA, "ethics", true);
    expect(openB).toEqual({ screen: "section", sectionId: "ethics" });

    const collapsed = toggleSectionNav(openB, "ethics", true);
    expect(collapsed).toEqual(OVERVIEW_NAV);

    const selected = selectSentenceNav("ethics", 1);
    const compare = openCompareNav(selected);
    const editFromCompare = openEditNav(compare);
    expect(editFromCompare).toEqual({
      screen: "edit",
      sectionId: "ethics",
      editTarget: { type: "edit", sentencePos: 1 },
      returnScreen: "compare",
    });

    expect(stepBackNav(editFromCompare)).toEqual(compare);
    expect(stepBackNav(compare)).toEqual(selected);
    expect(stepBackNav(selected)).toEqual({ screen: "section", sectionId: "ethics" });
    expect(stepBackNav({ screen: "section", sectionId: "ethics" })).toEqual(OVERVIEW_NAV);
    expect(stepBackNav(OVERVIEW_NAV)).toBeNull();

    const addNav = openAddNav("ethics", 2);
    expect(afterSaveNav()).toEqual(OVERVIEW_NAV);
    expect(stepBackNav(addNav)).toEqual({ screen: "section", sectionId: "ethics" });
  });
});
