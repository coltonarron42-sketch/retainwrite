import { describe, expect, it } from "vitest";
import {
  applySentenceCommitToStore,
  createSerialSentenceSaveQueue,
} from "@/lib/drafting/serial-section-sentence-save";

describe("QA n=138 rapid sentence commits", () => {
  it("ignores a repeat commit of the same sentence text", () => {
    const prior = ["First sentence here."];
    expect(applySentenceCommitToStore(prior, "First sentence here.").skipped).toBe(true);
    const added = applySentenceCommitToStore(prior, "Second sentence here.");
    expect(added.skipped).toBe(false);
    expect(added.next).toEqual(["First sentence here.", "Second sentence here."]);
  });

  it("serializes three overlapping async saves into order 1,2,3 without duplicates", async () => {
    let store: Record<string, string[]> = { body1: [] };
    const persistOrder: string[] = [];
    const queue = createSerialSentenceSaveQueue({
      getSentences: (key) => store[key] ?? [],
      setSentences: (key, sentences) => {
        store = { ...store, [key]: sentences };
      },
      persist: async ({ sentence, committed, nextSentences }) => {
        persistOrder.push(sentence);
        if (sentence === "Sentence 2.") {
          await new Promise((resolve) => setTimeout(resolve, 40));
        } else {
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
        expect(committed).toBe(nextSentences.join("\n"));
        expect(nextSentences.length).toBe(persistOrder.length);
        return true;
      },
    });

    const jobs = [
      queue.enqueue("body1", "Sentence 1.", []),
      queue.enqueue("body1", "Sentence 2.", []),
      queue.enqueue("body1", "Sentence 3.", []),
    ];
    await Promise.all(jobs);
    await queue.whenIdle();

    expect(store.body1).toEqual(["Sentence 1.", "Sentence 2.", "Sentence 3."]);
    expect(persistOrder).toEqual(["Sentence 1.", "Sentence 2.", "Sentence 3."]);
  });
});