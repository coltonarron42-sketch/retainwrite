import { describe, expect, it } from "vitest";
import { sourceIdeaIdsForCoachingCommit } from "@/lib/drafting/coaching-sentence-meta";
import { lockedNotesPreservedAcrossSave } from "@/lib/drafting/locked-notes-preserve";
import { paperDraftsFromRows, sectionContentKey } from "@/lib/papers/draft-box";
import {
  appendSentenceRecord,
  encodeSectionSentenceStore,
  loadSectionSentenceStore,
  parseSectionSentenceStore,
  referencedSourceIdeaIds,
  sectionSentencesKey,
  sentenceStoreFromLegacyPlainText,
} from "@/lib/papers/sentence-records";
import {
  nextSentenceStoreForSectionSave,
  reconcileSentenceStoreWithPlainText,
  sectionKeyFromContentFieldKey,
} from "@/lib/papers/section-sentence-save";
import type { DraftSectionRow } from "@/lib/drafting/write-order";

const sections: DraftSectionRow[] = [
  {
    key: "body1",
    title: "Body",
    kind: "body",
    status: "confirmed",
    lockedNotes: ["Sleep helps teens learn.", "Schools should start later."],
  },
  {
    key: "intro",
    title: "Intro",
    kind: "intro",
    status: "confirmed",
    lockedNotes: ["Thesis line only."],
  },
];

describe("PC-46 sentence storage", () => {
  it("creates ordered sentence records with stable ids", () => {
    let store = appendSentenceRecord({ v: 1, sentences: [] }, { text: "First.", sourceIdeaIds: ["body1:0"] });
    store = appendSentenceRecord(store, { text: "Second.", sourceIdeaIds: ["body1:1"] });
    expect(store.sentences.map((s) => s.order)).toEqual([0, 1]);
    expect(store.sentences[0]?.id).toBeTruthy();
    expect(store.sentences[0]?.id).not.toBe(store.sentences[1]?.id);
  });

  it("links 0, 1, and many source idea ids", () => {
    const none = appendSentenceRecord({ v: 1, sentences: [] }, { text: "No ideas.", sourceIdeaIds: [] });
    expect(none.sentences[0]?.sourceIdeaIds).toEqual([]);

    const one = appendSentenceRecord({ v: 1, sentences: [] }, { text: "One.", sourceIdeaIds: ["body1:0"] });
    expect(one.sentences[0]?.sourceIdeaIds).toEqual(["body1:0"]);

    const many = appendSentenceRecord({ v: 1, sentences: [] }, {
      text: "Many.",
      sourceIdeaIds: ["body1:0", "body1:1", "extra"],
    });
    expect(many.sentences[0]?.sourceIdeaIds).toEqual(["body1:0", "body1:1", "extra"]);
  });

  it("reads legacy single-string drafts unchanged in paperDraftsFromRows", () => {
    const legacy = "Schools need later start times. Teens are tired.";
    const rows = [{ field_key: sectionContentKey("intro"), draft_text: legacy }];
    expect(paperDraftsFromRows(rows).intro).toBe(legacy);
    expect(loadSectionSentenceStore("intro", rows, legacy).sentences.length).toBeGreaterThan(0);
  });

  it("keeps used idea ids recoverable after sentences are saved", () => {
    let store = appendSentenceRecord({ v: 1, sentences: [] }, { text: "A.", sourceIdeaIds: ["body1:0"] });
    store = appendSentenceRecord(store, { text: "B.", sourceIdeaIds: ["body1:1"] });
    const used = referencedSourceIdeaIds(store);
    expect(used.has("body1:0")).toBe(true);
    expect(used.has("body1:1")).toBe(true);
  });

  it("maps coaching commit to ghost intent id for the active slot", () => {
    expect(sourceIdeaIdsForCoachingCommit(sections, "body1", "")).toEqual(["body1:0"]);
    expect(sourceIdeaIdsForCoachingCommit(sections, "body1", "Sleep helps teens learn.")).toEqual(["body1:1"]);
    expect(sourceIdeaIdsForCoachingCommit([], "body1", "")).toEqual([]);
  });

  it("does not drop locked notes when comparing section metadata (save guard)", () => {
    const after: DraftSectionRow[] = sections.map((row) => ({ ...row, lockedNotes: [...(row.lockedNotes ?? [])] }));
    expect(lockedNotesPreservedAcrossSave(sections, after)).toBe(true);
    const trimmed: DraftSectionRow[] = [
      { ...sections[0]!, lockedNotes: [sections[0]!.lockedNotes![0]!] },
      sections[1]!,
    ];
    expect(lockedNotesPreservedAcrossSave(sections, trimmed)).toBe(false);
  });

  it("stores sentence payload in sibling autosave key without affecting prose key", () => {
    const sectionKey = "intro";
    expect(sectionKeyFromContentFieldKey(sectionContentKey(sectionKey))).toBe(sectionKey);
    expect(sectionKeyFromContentFieldKey(sectionSentencesKey(sectionKey))).toBeNull();
    const store = nextSentenceStoreForSectionSave({
      existingStoreRaw: null,
      legacyPlainText: "",
      sentenceCommit: { text: "Hello.", sourceIdeaIds: ["intro:0"] },
      fullPlainText: "Hello.",
    });
    const encoded = encodeSectionSentenceStore(store);
    expect(parseSectionSentenceStore(encoded)?.sentences[0]?.sourceIdeaIds).toEqual(["intro:0"]);
    const rows = [
      { field_key: sectionContentKey(sectionKey), draft_text: "Hello." },
      { field_key: sectionSentencesKey(sectionKey), draft_text: encoded },
    ];
    expect(paperDraftsFromRows(rows).intro).toBe("Hello.");
  });

  it("reconciles bulk section text while preserving known source links", () => {
    const store = sentenceStoreFromLegacyPlainText("One. Two.");
    store.sentences[0]!.sourceIdeaIds = ["body1:0"];
    const next = reconcileSentenceStoreWithPlainText(store, "One. Two.");
    expect(next.sentences[0]?.sourceIdeaIds).toEqual(["body1:0"]);
  });
});