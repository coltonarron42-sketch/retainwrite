import { describe, expect, it } from "vitest";
import {
  applySentenceCommitToStore,
  createSerialSentenceSaveQueue,
  draftTextAfterSentenceCommit,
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

  it("continues the queue after a thrown persist on job 1", async () => {
    let store: Record<string, string[]> = { body1: [] };
    const persistOrder: string[] = [];
    const queue = createSerialSentenceSaveQueue({
      getSentences: (key) => store[key] ?? [],
      setSentences: (key, sentences) => {
        store = { ...store, [key]: sentences };
      },
      persist: async ({ sentence }) => {
        persistOrder.push(sentence);
        if (sentence === "Sentence 1.") throw new Error("offline");
        return true;
      },
    });

    const r1 = await queue.enqueue("body1", "Sentence 1.", []);
    const jobs = [queue.enqueue("body1", "Sentence 2.", []), queue.enqueue("body1", "Sentence 3.", [])];
    expect(r1.ok).toBe(false);
    await Promise.all(jobs);
    await queue.whenIdle();

    expect(store.body1).toEqual(["Sentence 2.", "Sentence 3."]);
    expect(persistOrder).toEqual(["Sentence 1.", "Sentence 2.", "Sentence 3."]);
  });

  it("restores failed sentence to an empty box and clears after success", () => {
    const line = "My sentence here.";
    expect(
      draftTextAfterSentenceCommit({
        attemptedSentence: line,
        draftInBox: "",
        result: { ok: false, skipped: false },
      }),
    ).toBe(line);
    expect(
      draftTextAfterSentenceCommit({
        attemptedSentence: line,
        draftInBox: "",
        result: { ok: true, skipped: false },
      }),
    ).toBe("");
    expect(
      draftTextAfterSentenceCommit({
        attemptedSentence: line,
        draftInBox: "Next sentence.",
        result: { ok: true, skipped: false },
      }),
    ).toBe("Next sentence.");
  });
});