import { splitSentences } from "@/lib/style/metrics";

export const MECHANICS_READ_CLEAN_MESSAGE = "Mechanics read clean on what you wrote.";
export const MECHANICS_LOW_SCORE_NO_ISSUE_MESSAGE =
  "Pau scored mechanics lower; proofread sentence by sentence for punctuation and run-ons.";

const COMMON_MISSPELLINGS =
  /\b(recieve|occured|definately|seperate|goverment|accomodate|neccessary|beleive|wierd)\b/i;

const INTRO_PHRASES = [
  "in conclusion",
  "in summary",
  "in fact",
  "in addition",
  "for example",
  "for instance",
  "on the other hand",
  "as a result",
  "of course",
  "after all",
  "to begin",
  "however",
  "therefore",
  "moreover",
  "furthermore",
  "additionally",
  "also",
  "first",
  "second",
  "third",
  "next",
  "finally",
  "meanwhile",
  "similarly",
  "likewise",
  "consequently",
  "thus",
  "hence",
  "overall",
  "still",
];

const SUBORDINATE = new Set([
  "because",
  "when",
  "if",
  "although",
  "though",
  "while",
  "since",
  "unless",
  "until",
  "after",
  "before",
  "whereas",
  "once",
  "whenever",
  "wherever",
]);

/** After a comma: relative pronoun, subordinator, or participle phrase — not a splice. */
const RELATIVE_AFTER_COMMA = new Set([
  "which",
  "who",
  "whom",
  "whose",
  "that",
  "where",
  "when",
  "while",
  "because",
  "although",
  "since",
  "if",
  "unless",
]);

const PARTICIPLE_ING_BLOCKLIST = new Set([
  "thing",
  "during",
  "nothing",
  "something",
  "everything",
  "anything",
  "bring",
  "ring",
  "sing",
  "swing",
  "string",
  "spring",
]);

const COORDINATING = new Set(["and", "but", "or", "so", "yet", "nor", "for"]);

const PRONOUNS = new Set([
  "i",
  "you",
  "he",
  "she",
  "it",
  "we",
  "they",
  "there",
  "this",
  "that",
  "these",
  "those",
]);

const DETERMINERS = new Set(["the", "a", "an", "my", "our", "their", "his", "her", "its", "your"]);
const QUANTIFIER_DETERMINERS = new Set(["many", "several", "few", "some", "most", "each", "every"]);
const LEADING_ADJECTIVE_OPENERS = new Set([
  "tired",
  "hungry",
  "excited",
  "proud",
  "happy",
  "sad",
  "angry",
  "worried",
  "pleased",
  "thrilled",
  "relieved",
  "surprised",
  "lonely",
  "afraid",
  "ready",
  "willing",
  "able",
  "unable",
  "concerned",
  "determined",
]);

const AUXILIARIES = new Set([
  "is",
  "are",
  "was",
  "were",
  "am",
  "be",
  "been",
  "being",
  "has",
  "have",
  "had",
  "do",
  "does",
  "did",
  "can",
  "could",
  "will",
  "would",
  "shall",
  "should",
  "may",
  "might",
  "must",
  "cannot",
  "can't",
  "won't",
  "don't",
  "doesn't",
  "didn't",
  "isn't",
  "aren't",
  "wasn't",
  "weren't",
]);

const IRREGULAR_FINITE = new Set([
  "went",
  "came",
  "had",
  "was",
  "were",
  "did",
  "made",
  "took",
  "got",
  "said",
  "bought",
  "stopped",
  "died",
  "ran",
  "saw",
  "gave",
  "found",
  "left",
  "felt",
  "knew",
  "told",
  "met",
  "sat",
  "sent",
  "built",
  "kept",
  "lost",
  "paid",
  "read",
  "heard",
  "held",
  "stood",
  "wrote",
  "brought",
  "began",
  "drank",
  "drove",
  "fell",
  "flew",
  "grew",
  "led",
  "lay",
  "rode",
  "rose",
  "sang",
  "spoke",
  "swam",
  "taught",
  "thought",
  "threw",
  "woke",
  "won",
]);

function wordToken(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z']/g, "");
}

/** Pattern-based finite verb guess (precision-first). */
export function looksLikeFiniteVerb(raw: string, subjectHint?: string): boolean {
  const w = wordToken(raw);
  const subject = subjectHint ? wordToken(subjectHint) : "";
  if (!w || w.length < 2) return false;
  if (AUXILIARIES.has(w)) return true;
  if (IRREGULAR_FINITE.has(w)) return true;
  if (w.length >= 4 && /ed$/.test(w) && !/eed$/.test(w)) return true;
  if (
    w.length >= 4 &&
    /(loves|prefers|makes|takes|comes|goes|does|says|gets|runs|stops|starts|seems|needs|wants|helps|shows|knows|thinks|feels|keeps|asks|works|looks|sounds|becomes|appears|allows|includes|remains|reports|requires|expects|provides|happens|offers|creates|reads|learns|builds|plays|pays|follows|decides|supports|support|suggests|complains|focuses|tries|carries|varies|dies|lies|means|matters|improves|costs|delays)$/i.test(
      w,
    )
  ) {
    return true;
  }
  if (
    subject &&
    (PRONOUNS.has(subject) || DETERMINERS.has(subject)) &&
    w.length >= 3 &&
    /[^s]s$/.test(w) &&
    !w.endsWith("ss") &&
    !["as", "is", "us", "this", "his", "was", "has", "bus", "plus"].includes(w)
  ) {
    return /[bcdfghjklmnpqrtvwxyz]s$/i.test(w);
  }
  if (
    [
      "need",
      "want",
      "know",
      "think",
      "see",
      "make",
      "get",
      "say",
      "go",
      "work",
      "help",
      "use",
      "find",
      "give",
      "tell",
      "feel",
      "leave",
      "keep",
      "let",
      "put",
      "mean",
      "seem",
      "look",
      "sleep",
      "stay",
      "run",
      "move",
      "live",
      "believe",
      "include",
      "continue",
      "set",
      "learn",
      "change",
      "lead",
      "watch",
      "follow",
      "stop",
      "create",
      "speak",
      "read",
      "spend",
      "grow",
      "open",
      "walk",
      "win",
      "offer",
      "remember",
      "consider",
      "appear",
      "buy",
      "wait",
      "serve",
      "build",
      "fall",
      "cut",
      "reach",
      "remain",
      "suggest",
      "raise",
      "pass",
      "sell",
      "require",
      "report",
      "decide",
      "pull",
      "complain",
      "focus",
      "start",
      "turn",
      "try",
      "ask",
      "call",
      "show",
      "play",
      "pay",
      "meet",
      "add",
      "sit",
      "stand",
      "lose",
      "add",
      "hear",
      "plan",
      "hold",
      "carry",
      "bring",
      "happen",
      "provide",
      "allow",
      "cover",
      "expect",
      "involve",
      "succeed",
      "accept",
      "manage",
      "enter",
      "raise",
      "save",
      "hit",
      "lie",
      "beat",
      "wear",
      "seek",
      "eat",
    ].includes(w)
  ) {
    return true;
  }
  return false;
}

function clauseHasFiniteVerbNearStart(words: string[], verbStart: number): boolean {
  const subject = wordToken(words[verbStart - 1] ?? words[0] ?? "");
  for (let i = verbStart; i < Math.min(words.length, verbStart + 4); i++) {
    if (looksLikeFiniteVerb(words[i] ?? "", subject)) return true;
    const token = wordToken(words[i] ?? "");
    if (AUXILIARIES.has(token) && words[i + 1]) return true;
  }
  return false;
}

function startsWithIntro(text: string): boolean {
  const lower = text.toLowerCase().trim();
  return INTRO_PHRASES.some(
    (phrase) => lower === phrase || lower.startsWith(`${phrase} `) || lower.startsWith(`${phrase},`),
  );
}

function startsWithSubordinate(text: string): boolean {
  const trimmed = text.trim();
  if (/^(even though|even if)\b/i.test(trimmed)) return true;
  const first = wordToken(trimmed.split(/\s+/)[0] ?? "");
  return SUBORDINATE.has(first);
}

/** Only the token(s) immediately after a comma — not a later "that" in the first clause. */
function startsWithRelativeSubordinateOrParticipleAfterComma(text: string): boolean {
  const trimmed = text.trim().replace(/[.!?]+$/, "");
  if (!trimmed) return false;
  if (/^(even though|even if)\b/i.test(trimmed)) return true;
  const words = trimmed.split(/\s+/).filter(Boolean);
  const first = wordToken(words[0] ?? "");
  if (RELATIVE_AFTER_COMMA.has(first)) return true;
  if (SUBORDINATE.has(first)) return true;
  if (first.length >= 4 && /ing$/i.test(first) && !PARTICIPLE_ING_BLOCKLIST.has(first)) {
    return true;
  }
  return false;
}

function shortClauseHasSubjectAndFiniteVerb(text: string): boolean {
  // #510: stop at the next comma so a series item ("get better grades, and can...") is checked on its own words.
  const head = text.split(",")[0] ?? "";
  const trimmed = head.trim().replace(/[.!?]+$/, "");
  if (!trimmed || startsWithIntro(trimmed) || startsWithSubordinate(trimmed)) return false;
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 18) return false;
  const first = wordToken(words[0] ?? "");
  if (COORDINATING.has(first)) return false;
  if (PRONOUNS.has(first)) {
    return clauseHasFiniteVerbNearStart(words, 1);
  }
  if (DETERMINERS.has(first) && words.length >= 3) {
    return clauseHasFiniteVerbNearStart(words, 2);
  }
  if (/^[A-Z][a-zA-Z]+$/.test(words[0] ?? "")) {
    return clauseHasFiniteVerbNearStart(words, 1);
  }
  if (
    /^[a-z]{3,}$/.test(first) &&
    !COORDINATING.has(first) &&
    !SUBORDINATE.has(first) &&
    !looksLikeFiniteVerb(first)
  ) {
    return clauseHasFiniteVerbNearStart(words, 1);
  }
  return false;
}

function isQuoteChar(char: string | undefined): boolean {
  return char === '"' || char === "\u201c" || char === "\u201d";
}

/** Comma indices that are not inside dialogue quotes or flush against a quote mark. */
function commaBoundariesOutsideQuotes(text: string): number[] {
  const indices: number[] = [];
  let inQuote = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (isQuoteChar(ch)) {
      inQuote = !inQuote;
      continue;
    }
    if (ch !== "," || inQuote) continue;
    if (isQuoteChar(text[i - 1]) || isQuoteChar(text[i + 1])) continue;
    if (/^\s*["\u201c]/.test(text.slice(i + 1))) continue;
    indices.push(i);
  }
  return indices;
}

function indexOfExplicitSubject(words: string[]): number {
  for (let i = 0; i < words.length; i++) {
    const token = wordToken(words[i] ?? "");
    if (PRONOUNS.has(token)) return i;
    if (DETERMINERS.has(token) && words[i + 1]) return i;
    if (QUANTIFIER_DETERMINERS.has(token) && words[i + 1]) return i;
    if (i === 0 && /^[A-Z][a-zA-Z]+$/.test(words[i] ?? "")) {
      if (LEADING_ADJECTIVE_OPENERS.has(token)) continue;
      if (wordToken(words[1] ?? "") === "and") continue;
      return i;
    }
  }
  return -1;
}

function leftClauseHasExplicitSubjectWithFiniteVerb(left: string): boolean {
  const words = left.trim().replace(/[.!?]+$/, "").split(/\s+/).filter(Boolean);
  if (words.length < 2) return false;
  const subjectIdx = indexOfExplicitSubject(words);
  if (subjectIdx < 0) return false;
  const subjectToken = wordToken(words[subjectIdx] ?? "");
  let verbStart = subjectIdx + 1;
  if (DETERMINERS.has(subjectToken) || QUANTIFIER_DETERMINERS.has(subjectToken)) {
    verbStart = subjectIdx + 2;
  }
  const slice = words.slice(subjectIdx);
  return clauseHasFiniteVerbNearStart(slice, verbStart - subjectIdx);
}

function commaSplice(sentence: string): boolean {
  const trimmed = sentence.replace(/\s+/g, " ").trim();
  if (startsWithIntro(trimmed) || startsWithSubordinate(trimmed)) return false;
  const boundaries = commaBoundariesOutsideQuotes(trimmed);
  if (!boundaries.length) return false;
  for (const index of boundaries) {
    const left = trimmed.slice(0, index).trim();
    const right = trimmed.slice(index + 1).trim();
    if (startsWithIntro(left) || startsWithSubordinate(left)) continue;
    if (startsWithRelativeSubordinateOrParticipleAfterComma(right)) continue;
    if (leftClauseHasExplicitSubjectWithFiniteVerb(left) && shortClauseHasSubjectAndFiniteVerb(right)) {
      return true;
    }
  }
  return false;
}

function hasFiniteVerb(text: string): boolean {
  const words = text.split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const subject = wordToken(words[i - 1] ?? "");
    if (looksLikeFiniteVerb(words[i] ?? "", subject)) return true;
    if (AUXILIARIES.has(wordToken(words[i] ?? "")) && words[i + 1]) return true;
  }
  return false;
}

function independentClauseCount(words: string[]): number {
  let count = 0;
  for (let i = 0; i < words.length - 1; i++) {
    const token = wordToken(words[i] ?? "");
    if (!token || COORDINATING.has(token) || SUBORDINATE.has(token)) continue;
    if (!PRONOUNS.has(token) && !/^[a-z]{3,}$/.test(token)) continue;
    const window = words.slice(i + 1, i + 4);
    if (!window.some((word) => looksLikeFiniteVerb(word))) continue;
    count += 1;
    i += 1;
  }
  return count;
}

function isRunOn(sentence: string): boolean {
  const body = sentence.replace(/[.!?]+$/, "").replace(/\s+/g, " ").trim();
  const words = body.split(/\s+/).filter(Boolean);
  if (words.length < 40) return false;
  if (/[;:]/.test(body)) return false;
  if (/\b(and|but|or|so|yet|nor)\b/i.test(body)) return false;
  return independentClauseCount(words) >= 2;
}

/** Precise mechanics issue, or null when unsure. */
export function detectMechanicsIssue(sentence: string): string | null {
  const trimmed = sentence.replace(/\s+/g, " ").trim();
  if (trimmed.length < 10) return null;
  if (/\s{2,}/.test(sentence)) return "extra spacing";
  if (COMMON_MISSPELLINGS.test(trimmed)) return "possible spelling mistake";
  if (/\b(\w+)\s+\1\b/i.test(trimmed) && !/\b(had|that)\s+\1\b/i.test(trimmed)) {
    return "a word appears twice in a row";
  }
  if (/^[a-z]/.test(trimmed) && hasFiniteVerb(trimmed) && !/^i['\s]/i.test(trimmed)) {
    return "sentence may need a capital letter at the start";
  }
  if (/(^|\s)i(\s|'|,)/.test(trimmed)) return "lowercase i where I may be needed";
  if (commaSplice(trimmed)) return "a comma may be joining two sentences (comma splice)";
  if (isRunOn(sentence)) return "this long sentence may be a run-on — try splitting it";
  const wordCount = trimmed.split(/\s+/).length;
  if (wordCount >= 10 && /[^.!?"')\]]$/.test(trimmed) && hasFiniteVerb(trimmed)) {
    return "sentence may be missing end punctuation";
  }
  if (/;;|,,|\.\.(?!\.)/.test(trimmed)) return "repeated punctuation";
  if (/\s+[,.;]/.test(trimmed)) return "punctuation spacing";
  return null;
}

function formatMechanicsQuote(issue: string, sentence: string): string {
  return `Mechanics: ${issue} in "${sentence.trim()}"`;
}

type MechanicsDraftOptions = {
  scorePercent?: number;
  allowReadClean?: boolean;
  sectionSentences?: Record<string, string[]>;
  sectionOrder?: string[];
};

function orderedDraftKeys(
  drafts: Record<string, string | null | undefined>,
  sectionSentences?: Record<string, string[]>,
  sectionOrder?: string[],
): string[] {
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const key of [
    ...(sectionOrder ?? []),
    ...Object.keys(drafts),
    ...Object.keys(sectionSentences ?? {}),
  ]) {
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  return keys;
}

function sentencesForSection(
  key: string,
  drafts: Record<string, string | null | undefined>,
  sectionSentences?: Record<string, string[]>,
): string[] {
  const listed = sectionSentences?.[key]?.map((s) => s.trim()).filter(Boolean);
  if (listed?.length) return listed;
  const text = drafts[key];
  if (!text?.trim()) return [];
  return splitSentences(text);
}

/** Whole-sentence quote with its section key when a concrete mechanics issue exists; clean copy only at high scores. */
export function mechanicsIssueFromDraftTexts(
  drafts: Record<string, string | null | undefined>,
  options?: MechanicsDraftOptions,
): { note: string; sectionKey: string | null } {
  const scorePercent = options?.scorePercent ?? 100;
  const allowReadClean = options?.allowReadClean ?? scorePercent >= 85;
  for (const key of orderedDraftKeys(drafts, options?.sectionSentences, options?.sectionOrder)) {
    for (const sentence of sentencesForSection(key, drafts, options?.sectionSentences)) {
      const issue = detectMechanicsIssue(sentence);
      if (!issue) continue;
      const quoted = sentence.trim();
      if (quoted.length < 10) continue;
      return { note: formatMechanicsQuote(issue, quoted), sectionKey: key };
    }
  }
  if (allowReadClean && scorePercent >= 85) {
    return { note: MECHANICS_READ_CLEAN_MESSAGE, sectionKey: null };
  }
  return { note: MECHANICS_LOW_SCORE_NO_ISSUE_MESSAGE, sectionKey: null };
}

/** Whole-sentence quote when a concrete mechanics issue exists; clean copy only at high scores. */
export function mechanicsNoteFromDraftTexts(
  drafts: Record<string, string | null | undefined>,
  options?: MechanicsDraftOptions,
): string {
  return mechanicsIssueFromDraftTexts(drafts, options).note;
}

/** Strength line for Mechanics — never repeats the quoted gap sentence and never merges separate sentences. */
export function mechanicsWorksFromDraftTexts(
  drafts: Record<string, string | null | undefined>,
  missingNote: string,
  options?: { sectionSentences?: Record<string, string[]>; sectionOrder?: string[] },
): string {
  const missingQuote = missingNote.match(/"([^"]+)"/)?.[1]?.trim();
  for (const key of orderedDraftKeys(drafts, options?.sectionSentences, options?.sectionOrder)) {
    for (const sentence of sentencesForSection(key, drafts, options?.sectionSentences)) {
      if (detectMechanicsIssue(sentence)) continue;
      const quoted = sentence.replace(/\s+/g, " ").trim();
      if (quoted.length < 15) continue;
      if (!/[.!?"')\]]$/.test(quoted)) continue;
      if (missingQuote && quoted === missingQuote) continue;
      return `A readable sentence: "${quoted}"`.slice(0, 240);
    }
  }
  if (/read clean/i.test(missingNote)) {
    return "Sentences are punctuated consistently on what you wrote.".slice(0, 240);
  }
  return "Several sentences read smoothly even where a small fix would help.".slice(0, 240);
}