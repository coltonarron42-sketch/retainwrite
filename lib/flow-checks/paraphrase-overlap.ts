const STOP_WORDS = new Set([
  "about",
  "after",
  "again",
  "against",
  "among",
  "because",
  "being",
  "between",
  "could",
  "during",
  "every",
  "first",
  "from",
  "have",
  "into",
  "more",
  "other",
  "people",
  "research",
  "should",
  "their",
  "there",
  "these",
  "those",
  "through",
  "treatment",
  "trial",
  "trials",
  "when",
  "which",
  "while",
  "with",
  "would",
]);

export function wordStem(token: string): string {
  const w = token.toLowerCase();
  if (w.length <= 4) return w;
  const suffixes = ["ingly", "edly", "ment", "tion", "ness", "able", "ible", "ous", "ive", "ing", "ed", "es", "s", "ly"];
  for (const sfx of suffixes) {
    if (w.endsWith(sfx) && w.length - sfx.length >= 4) return w.slice(0, -sfx.length);
  }
  return w;
}

export function contentWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 5 && !STOP_WORDS.has(w)),
  );
}

export function matchTokens(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
  const out = new Set<string>();
  for (const w of words) {
    out.add(w);
    out.add(wordStem(w));
  }
  return out;
}

export function stemOverlapHits(sentence: string, body: string): number {
  const s = matchTokens(sentence);
  const b = matchTokens(body);
  let hits = 0;
  for (const t of s) {
    if (b.has(t)) hits += 1;
  }
  return hits;
}

/** Content-word overlap between sentence and source — not a fixed phrase list. */
export function paraphraseIdeaOverlap(sentence: string, body: string): boolean {
  const s = contentWords(sentence);
  if (s.size < 3) return false;
  const b = contentWords(body);
  let hits = 0;
  for (const w of s) {
    if (b.has(w)) hits += 1;
  }
  const need = Math.min(4, Math.max(3, Math.ceil(s.size * 0.3)));
  if (hits >= need) return true;
  return stemOverlapHits(sentence, body) >= 5;
}

export function distinctivePhraseMatch(sentence: string, body: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const s = norm(sentence);
  const b = norm(body);
  const words = s.split(" ").filter((w) => w.length > 2);
  for (let len = 4; len >= 4; len--) {
    for (let i = 0; i + len <= words.length; i++) {
      const phrase = words.slice(i, i + len).join(" ");
      if (phrase.length >= 22 && b.includes(phrase)) return true;
    }
  }
  return false;
}