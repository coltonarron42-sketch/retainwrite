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

const IDEA_PHRASES = [
  "for themselves",
  "own choices",
  "make their own",
  "informed consent",
  "fully informed",
  "allowed to make",
];

/** Short paraphrase cues that appear in both sentence and source body. */
export function paraphraseIdeaOverlap(sentence: string, body: string): boolean {
  const s = sentence.toLowerCase();
  const b = body.toLowerCase();
  let hits = 0;
  for (const phrase of IDEA_PHRASES) {
    if (s.includes(phrase) && b.includes(phrase)) hits += 1;
  }
  if (s.includes("decide for themselves") && b.includes("for themselves")) hits += 1;
  if (s.includes("fully informed") && b.includes("informed")) hits += 1;
  return hits >= 2;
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