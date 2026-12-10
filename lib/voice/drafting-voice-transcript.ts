/** One line in the main-chat voice transcript block (after a call ends). */
export type VoiceThreadLine = { who: "you" | "pau"; text: string };

export function normVoiceCompare(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type LiveRow = { who: "you" | "pau"; text: string; saved?: boolean; cancelled?: boolean };

/**
 * v4b: after a call, show Pau/student turns once. Drop student rows that duplicate
 * a sentence already saved to the draft (the slip shows that sentence once).
 */
export function voiceThreadAfterCall(live: LiveRow[], savedSentences: string[]): VoiceThreadLine[] {
  const saved = new Set(
    savedSentences.map(normVoiceCompare).filter((line) => line.length > 0),
  );
  const out: VoiceThreadLine[] = [];
  const seen = new Set<string>();
  for (const row of live) {
    if (row.cancelled) continue;
    if (row.saved && row.who === "you") continue;
    const text = row.text.trim();
    if (!text) continue;
    const key = `${row.who}:${normVoiceCompare(text)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (row.who === "you" && saved.has(normVoiceCompare(text))) continue;
    out.push({ who: row.who, text });
  }
  return out;
}

export function appendVoiceArchive(prev: VoiceThreadLine[], next: VoiceThreadLine[]): VoiceThreadLine[] {
  if (!next.length) return prev;
  const seen = new Set(prev.map((line) => `${line.who}:${normVoiceCompare(line.text)}`));
  const merged = [...prev];
  for (const line of next) {
    const key = `${line.who}:${normVoiceCompare(line.text)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(line);
  }
  return merged;
}