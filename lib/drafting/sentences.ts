import { splitSentences } from "@/lib/text/sentences";

export { splitSentences };

export function commitSentence(existing: string[], next: string): string[] {
  const parts = splitSentences(next);
  if (parts.length === 0) return existing;
  const merged = [...existing];
  for (const part of parts) {
    const last = merged[merged.length - 1];
    if (last === part) continue;
    merged.push(part);
  }
  return merged;
}

/** Reload path: split stored prose into sentences and drop back-to-back duplicates. */
export function sentencesFromStoredProse(text: string): string[] {
  const parts = splitSentences(text.trim()).filter(Boolean);
  const out: string[] = [];
  for (const part of parts) {
    if (out[out.length - 1] === part) continue;
    out.push(part);
  }
  return out;
}
