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
  proseEndsWithCommittedSentence,
  reconcileSentenceStoreWithPlainText,
  sectionKeyFromContentFieldKey,
  sentenceStoreAfterSectionProseUpdate,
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
      proseBeforeSave: "",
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

  it("seeds legacy prose before first sentenceCommit and keeps first-two ids", () => {
    const before = "Alpha is first. Beta is second.";
    const legacySeed = sentenceStoreFromLegacyPlainText(before);
    const commit = "Gamma is third.";
    const full = `${before} ${commit}`;
    const store = nextSentenceStoreForSectionSave({
      existingStoreRaw: null,
      proseBeforeSave: before,
      sentenceCommit: { text: commit, sourceIdeaIds: ["body1:2"] },
      fullPlainText: full,
    });
    expect(store.sentences).toHaveLength(3);
    expect(store.sentences.map((row) => row.order)).toEqual([0, 1, 2]);
    expect(store.sentences[0]?.text).toBe(legacySeed.sentences[0]?.text);
    expect(store.sentences[1]?.text).toBe(legacySeed.sentences[1]?.text);
    const id0 = store.sentences[0]!.id;
    const id1 = store.sentences[1]!.id;
    const again = reconcileSentenceStoreWithPlainText(store, full);
    expect(again.sentences[0]?.id).toBe(id0);
    expect(again.sentences[1]?.id).toBe(id1);
    expect(store.sentences[2]?.text).toContain("Gamma");
  });

  it("reconciles instead of duplicating when full prose already ends with the commit", () => {
    const before = "One. Two.";
    const commit = "Three.";
    const full = `${before} ${commit}`;
    expect(proseEndsWithCommittedSentence(before, commit)).toBe(false);
    expect(proseEndsWithCommittedSentence(`${before} ${commit}`, commit)).toBe(true);
    const store = nextSentenceStoreForSectionSave({
      existingStoreRaw: null,
      proseBeforeSave: before,
      sentenceCommit: { text: commit, sourceIdeaIds: [] },
      fullPlainText: full,
    });
    expect(store.sentences).toHaveLength(3);
    expect(store.sentences.filter((row) => row.text.includes("Three"))).toHaveLength(1);
  });

  it("flow-checks fix path reconciles sentence records and preserves unchanged ids", () => {
    const original = sentenceStoreFromLegacyPlainText("One. Two. Three.");
    original.sentences[0]!.sourceIdeaIds = ["body1:0"];
    const encoded = encodeSectionSentenceStore(original);
    const fixedProse = "One fixed. Two. Three.";
    const updated = sentenceStoreAfterSectionProseUpdate({
      existingStoreRaw: encoded,
      updatedPlainText: fixedProse,
    });
    expect(updated.sentences[0]?.text).toBe("One fixed.");
    expect(updated.sentences[0]?.id).toBe(original.sentences[0]?.id);
    expect(updated.sentences[0]?.sourceIdeaIds).toEqual(["body1:0"]);
    expect(updated.sentences[1]?.id).toBe(original.sentences[1]?.id);
  });

  it("reconciles bulk section text while preserving known source links", () => {
    const store = sentenceStoreFromLegacyPlainText("One. Two.");
    store.sentences[0]!.sourceIdeaIds = ["body1:0"];
    const next = reconcileSentenceStoreWithPlainText(store, "One. Two.");
    expect(next.sentences[0]?.sourceIdeaIds).toEqual(["body1:0"]);
  });
});