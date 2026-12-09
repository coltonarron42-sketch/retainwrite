// SOP: coaching only, never generate submission text

import { commitSentence } from "@/lib/drafting/sentences";

export function applySentenceCommitToStore(
  prior: string[],
  sentence: string,
): { next: string[]; skipped: boolean } {
  const trimmed = sentence.replace(/\s+/g, " ").trim();
  if (!trimmed) return { next: prior, skipped: true };
  if ((prior[prior.length - 1] ?? "") === trimmed) return { next: prior, skipped: true };
  const next = commitSentence(prior, trimmed);
  if (next.length === prior.length) return { next: prior, skipped: true };
  return { next, skipped: false };
}

export type SentencePersistRequest = {
  sectionKey: string;
  committed: string;
  nextSentences: string[];
  sentence: string;
  proseBefore: string;
  sourceIdeaIds: string[];
};

/** After a commit attempt: clear the box on success only when it still holds the committed line; restore on fail if empty. */
export function draftTextAfterSentenceCommit(input: {
  attemptedSentence: string;
  draftInBox: string;
  result: { ok: boolean; skipped: boolean };
}): string {
  const box = input.draftInBox.replace(/\s+/g, " ").trim();
  const attempted = input.attemptedSentence.replace(/\s+/g, " ").trim();
  if (input.result.ok || input.result.skipped) {
    return box === attempted ? "" : input.draftInBox;
  }
  return box ? input.draftInBox : attempted;
}

export type SerialSentenceSaveQueue = {
  enqueue: (sectionKey: string, sentence: string, sourceIdeaIds: string[]) => Promise<{ ok: boolean; skipped: boolean }>;
  whenIdle: () => Promise<void>;
  getPendingCount: () => number;
  subscribePending: (listener: (pending: number) => void) => () => void;
};

/** One in-flight sentence commit per section; jobs run in tap order from latest store. */
export function createSerialSentenceSaveQueue(input: {
  getSentences: (sectionKey: string) => string[];
  setSentences: (sectionKey: string, sentences: string[]) => void;
  persist: (request: SentencePersistRequest) => Promise<boolean>;
}): SerialSentenceSaveQueue {
  let chain = Promise.resolve();
  let pending = 0;
  const listeners = new Set<(count: number) => void>();

  function notify() {
    for (const listener of listeners) listener(pending);
  }

  function enqueue(sectionKey: string, sentence: string, sourceIdeaIds: string[]) {
    return new Promise<{ ok: boolean; skipped: boolean }>((resolve) => {
      chain = chain
        .then(async () => {
          const prior = input.getSentences(sectionKey);
          const { next, skipped } = applySentenceCommitToStore(prior, sentence);
          if (skipped) {
            resolve({ ok: true, skipped: true });
            return;
          }
          pending += 1;
          notify();
          try {
            const committed = next.join("\n");
            const proseBefore = prior.join("\n");
            const ok = await input.persist({
              sectionKey,
              committed,
              nextSentences: next,
              sentence: sentence.replace(/\s+/g, " ").trim(),
              proseBefore,
              sourceIdeaIds,
            });
            if (ok) input.setSentences(sectionKey, next);
            resolve({ ok, skipped: false });
          } catch {
            resolve({ ok: false, skipped: false });
          } finally {
            pending -= 1;
            notify();
          }
        })
        .catch(() => undefined);
    });
  }

  return {
    enqueue,
    whenIdle: () => chain,
    getPendingCount: () => pending,
    subscribePending: (listener) => {
      listeners.add(listener);
      listener(pending);
      return () => listeners.delete(listener);
    },
  };
}