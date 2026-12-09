import { describe, expect, it } from "vitest";
import {
  nextSentenceStoreForSectionSave,
  persistedSectionProseForSave,
} from "@/lib/papers/section-sentence-save";
import { encodeSectionSentenceStore, sentenceStoreFromLegacyPlainText } from "@/lib/papers/sentence-records";

const s1 = "Placebo trials in depression can be fair when people are informed and kept safe.";
const s2 = "Researchers just need to match the study design to the situation.";

const bConclusion =
  "Both writers believed that conscience can outweigh obedience to unjust laws when moral duty demands it (Thoreau 8).";

describe("QA n=137 drafting save integrity", () => {
  it("paper A conclusion keeps both sentences when the client drops the first on commit", () => {
    const encoded = encodeSectionSentenceStore(sentenceStoreFromLegacyPlainText(s1));
    const out = persistedSectionProseForSave({
      existingStoreRaw: encoded,
      proseBeforeSave: s1,
      fullPlainText: s2,
      sentenceCommit: { text: s2, sourceIdeaIds: [] },
    });
    expect(out).toBe(`${s1} ${s2}`);
    expect(out).not.toMatch(/safe\. to the situation/);
  });

  it("paper A survives a stale partial autosave that only contained the tail of the new sentence", () => {
    const encoded = encodeSectionSentenceStore(sentenceStoreFromLegacyPlainText(s1));
    const staleIncoming = `${s1} to the situation.`;
    const out = persistedSectionProseForSave({
      existingStoreRaw: encoded,
      proseBeforeSave: s1,
      fullPlainText: staleIncoming,
      sentenceCommit: { text: s2, sourceIdeaIds: [] },
    });
    expect(out).toBe(`${s1} ${s2}`);
  });

  it("paper B conclusion does not duplicate a locked skeleton sentence", () => {
    const encoded = encodeSectionSentenceStore(sentenceStoreFromLegacyPlainText(bConclusion));
    const store = nextSentenceStoreForSectionSave({
      existingStoreRaw: encoded,
      proseBeforeSave: bConclusion,
      fullPlainText: bConclusion,
      sentenceCommit: { text: bConclusion, sourceIdeaIds: [] },
    });
    const prose = store.sentences.map((row) => row.text);
    expect(prose).toHaveLength(1);
    expect(prose[0]).toBe(bConclusion);
  });
});