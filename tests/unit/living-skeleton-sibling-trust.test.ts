import { describe, expect, it } from "vitest";
import { nextSentenceStoreForSectionSave } from "@/lib/papers/section-sentence-save";
import { encodeSectionSentenceStore } from "@/lib/papers/sentence-records";
import {
  draftSentenceRowsFromStore,
  mergeAutosaveSentenceRecords,
  resolveExistingSectionStoreRaw,
  sentenceRecordsBySectionFromDbRows,
} from "@/lib/server/papers/draft-sentences-store";
import {
  buildLivingSections,
  compareIdeasDisplay,
  LABEL_NO_IDEAS,
  sentenceRecordsFromAutosavePayload,
} from "@/lib/skeleton/living-model";
import type { PaperSection } from "@/lib/skeleton/sections";

const EVIDENCE_BODY_SECTIONS: PaperSection[] = [
  {
    id: "body",
    kicker: null,
    title: "body",
    group: "body",
    sectionKey: "body",
    completed: true,
    preview: [],
    notes: ["Accountability starts when leaders own mistakes early"],
  },
];

const EVIDENCE_S0_ID = "8715d0a4-9318-4c3c-a52f-59bb74a8e38f";
const EVIDENCE_S1_ID = "3f766a03-be41-4d41-9cd8-a33d4d03ecac";
const EVIDENCE_S2_ID = "f9b67aec-8e61-4a32-94bb-eddfa36a4efe";

const EVIDENCE_S0_TEXT = "First body sentence from the older store.";
const EVIDENCE_S1_TEXT = "Second body sentence from the older store.";
const EVIDENCE_S2_TEXT = "Third body sentence written at 07:40Z.";
const EVIDENCE_PROSE = `${EVIDENCE_S0_TEXT} ${EVIDENCE_S1_TEXT} ${EVIDENCE_S2_TEXT}`;
const HAND_ADDED_TEXT = "Fourth sentence hand-added in the Skeleton.";
const PROSE_AFTER_HAND_ADD = `${EVIDENCE_PROSE} ${HAND_ADDED_TEXT}`;

const EVIDENCE_SIBLING_RAW = encodeSectionSentenceStore({
  v: 1,
  sentences: [
    { id: EVIDENCE_S0_ID, text: EVIDENCE_S0_TEXT, order: 0, sourceIdeaIds: ["body:0"] },
    { id: EVIDENCE_S1_ID, text: EVIDENCE_S1_TEXT, order: 1, sourceIdeaIds: ["body:0"] },
    { id: EVIDENCE_S2_ID, text: EVIDENCE_S2_TEXT, order: 2, sourceIdeaIds: ["body:0"] },
  ],
});

describe("Living Skeleton sibling-store trust rule (evidence5 reproduction)", () => {
  it("gives a hand-added sentence empty sourceIdeaIds when saved without sentenceCommit", () => {
    const afterHandAdd = nextSentenceStoreForSectionSave({
      existingStoreRaw: EVIDENCE_SIBLING_RAW,
      proseBeforeSave: EVIDENCE_PROSE,
      fullPlainText: PROSE_AFTER_HAND_ADD,
    });

    expect(afterHandAdd.sentences).toHaveLength(4);
    expect(afterHandAdd.sentences[3]?.text).toBe(HAND_ADDED_TEXT);
    expect(afterHandAdd.sentences[3]?.sourceIdeaIds).toEqual([]);
  });

  it("strips post-#386 sibling-store body:0 links across hand-add Save and View ideas read path", () => {
    // POST autosave flow: sibling store carries ["body:0"] on all 3 rows with post-#386 updated_at.
    const existingStoreRaw = resolveExistingSectionStoreRaw({
      tableRecords: undefined,
      siblingRaw: EVIDENCE_SIBLING_RAW,
    });

    const nextStore = nextSentenceStoreForSectionSave({
      existingStoreRaw,
      proseBeforeSave: EVIDENCE_PROSE,
      fullPlainText: PROSE_AFTER_HAND_ADD,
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

    // GET autosave merge path with sibling store only (post-#386 updated_at).
    const merged = mergeAutosaveSentenceRecords({
      tableSentences: {},
      autosaveRows: [
        {
          field_key: "draft:body:sentences",
          draft_text: EVIDENCE_SIBLING_RAW,
          updated_at: "2026-12-11T07:40:31.591Z",
        },
      ],
    });
    expect(merged.body?.map((rec) => rec.sourceIdeaIds)).toEqual([[], [], []]);

    // Dock read path: sentenceRecordsFromAutosavePayload -> buildLivingSections -> View ideas.
    const dockRecords = sentenceRecordsFromAutosavePayload({
      sentenceRecords: {},
      drafts: [
        {
          fieldKey: "draft:body:sentences",
          text: EVIDENCE_SIBLING_RAW,
          updatedAt: "2026-12-11T07:40:31.591Z",
        },
      ],
    });
    const models = buildLivingSections({
      sections: EVIDENCE_BODY_SECTIONS,
      drafts: { body: EVIDENCE_PROSE },
      sentenceRecords: dockRecords,
    });
    const body = models[0]!;
    expect(body.sentences).toHaveLength(3);
    for (const sentence of body.sentences) {
      expect(sentence.sourceIdeaIds).toEqual([]);
      expect(sentence.linkedIdeas).toEqual([]);
      expect(compareIdeasDisplay(sentence.linkedIdeas)).toEqual({
        hasIdeas: false,
        emptyLabel: LABEL_NO_IDEAS,
        ideas: [],
      });
    }
  });

  it("trusts table links by sentence id match on save and read while sibling-only sentences get No ideas", () => {
    const trustedTableRows = sentenceRecordsBySectionFromDbRows([
      {
        section_key: "body",
        sentence_id: EVIDENCE_S0_ID,
        position: 0,
        sentence_text: EVIDENCE_S0_TEXT,
        source_idea_ids: ["body:0"],
      },
    ]);

    // POST save: table has trusted link for s0 only; sibling has ["body:0"] on all three.
    const existingStoreRaw = resolveExistingSectionStoreRaw({
      tableRecords: trustedTableRows.body,
      siblingRaw: EVIDENCE_SIBLING_RAW,
    });

    // Edit s0 in place and hand-add a 4th sentence.
    const editedProse = `First body sentence tightened in place. ${EVIDENCE_S1_TEXT} ${EVIDENCE_S2_TEXT} ${HAND_ADDED_TEXT}`;
    const afterEditAndAdd = nextSentenceStoreForSectionSave({
      existingStoreRaw,
      proseBeforeSave: EVIDENCE_PROSE,
      fullPlainText: editedProse,
    });

    expect(afterEditAndAdd.sentences).toHaveLength(4);
    expect(afterEditAndAdd.sentences[0]?.id).toBe(EVIDENCE_S0_ID);
    expect(afterEditAndAdd.sentences[0]?.sourceIdeaIds).toEqual(["body:0"]);
    expect(afterEditAndAdd.sentences[1]?.id).toBe(EVIDENCE_S1_ID);
    expect(afterEditAndAdd.sentences[1]?.sourceIdeaIds).toEqual([]);
    expect(afterEditAndAdd.sentences[2]?.id).toBe(EVIDENCE_S2_ID);
    expect(afterEditAndAdd.sentences[2]?.sourceIdeaIds).toEqual([]);
    expect(afterEditAndAdd.sentences[3]?.sourceIdeaIds).toEqual([]);

    // GET read path merges table links onto sibling records by id match.
    const merged = mergeAutosaveSentenceRecords({
      tableSentences: trustedTableRows,
      autosaveRows: [
        {
          field_key: "draft:body:sentences",
          draft_text: EVIDENCE_SIBLING_RAW,
          updated_at: "2026-12-11T07:40:31.591Z",
        },
      ],
    });
    const models = buildLivingSections({
      sections: EVIDENCE_BODY_SECTIONS,
      drafts: { body: EVIDENCE_PROSE },
      sentenceRecords: merged,
    });
    const body = models[0]!;
    expect(body.sentences[0]?.linkedIdeas.map((item) => item.text)).toEqual([
      "Accountability starts when leaders own mistakes early",
    ]);
    expect(compareIdeasDisplay(body.sentences[1]!.linkedIdeas).emptyLabel).toBe(LABEL_NO_IDEAS);
    expect(compareIdeasDisplay(body.sentences[2]!.linkedIdeas).emptyLabel).toBe(LABEL_NO_IDEAS);
  });

  it("preserves fresh drafting commit links in paper_draft_sentences and View ideas", () => {
    const freshText = "Leaders build trust when they admit mistakes quickly.";
    const store = nextSentenceStoreForSectionSave({
      existingStoreRaw: null,
      proseBeforeSave: "",
      sentenceCommit: { text: freshText, sourceIdeaIds: ["body:0"] },
      fullPlainText: freshText,
    });

    const dbRows = draftSentenceRowsFromStore({
      paperId: "paper-fresh",
      userId: "student-1",
      sectionKey: "body",
      store,
      now: "2026-12-11T10:05:00.000Z",
    });
    const loaded = sentenceRecordsBySectionFromDbRows(dbRows);
    const merged = mergeAutosaveSentenceRecords({
      tableSentences: loaded,
      autosaveRows: [],
    });
    const dockRecords = sentenceRecordsFromAutosavePayload({
      sentenceRecords: merged,
      drafts: [{ fieldKey: "draft:body", text: freshText }],
    });
    const models = buildLivingSections({
      sections: EVIDENCE_BODY_SECTIONS,
      drafts: { body: freshText },
      sentenceRecords: dockRecords,
    });

    expect(models[0]?.sentences[0]?.sourceIdeaIds).toEqual(["body:0"]);
    expect(compareIdeasDisplay(models[0]!.sentences[0]!.linkedIdeas)).toEqual({
      hasIdeas: true,
      emptyLabel: null,
      ideas: [
        {
          id: "body:0",
          text: "Accountability starts when leaders own mistakes early",
        },
      ],
    });
  });
});
