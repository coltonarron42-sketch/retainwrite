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

const FINITE_VERBS = new Set([
  "is",
  "are",
  "was",
  "were",
  "am",
  "be",
  "been",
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
  "don't",
  "doesn't",
  "didn't",
  "isn't",
  "aren't",
  "wasn't",
  "weren't",
  "make",
  "makes",
  "made",
  "need",
  "needs",
  "needed",
  "want",
  "wants",
  "show",
  "shows",
  "showed",
  "help",
  "helps",
  "helped",
  "think",
  "thinks",
  "seem",
  "seems",
  "get",
  "gets",
  "got",
  "go",
  "goes",
  "went",
  "say",
  "says",
  "said",
  "know",
  "knows",
  "find",
  "finds",
  "found",
  "use",
  "uses",
  "used",
  "include",
  "includes",
  "cause",
  "causes",
  "remain",
  "remains",
  "become",
  "becomes",
  "feel",
  "feels",
  "work",
  "works",
  "start",
  "starts",
  "keep",
  "keeps",
  "allow",
  "allows",
  "require",
  "requires",
  "support",
  "supports",
  "reduce",
  "reduces",
  "increase",
  "increases",
  "improve",
  "improves",
  "hurt",
  "hurts",
  "link",
  "links",
  "take",
  "takes",
  "give",
  "gives",
  "see",
  "sees",
  "saw",
  "report",
  "reports",
  "complain",
  "complains",
  "complained",
  "learn",
  "learns",
  "walk",
  "walks",
  "ring",
  "rings",
  "focus",
  "focuses",
  "build",
  "builds",
  "built",
  "stay",
  "stays",
  "stayed",
  "leave",
  "leaves",
  "left",
  "refuse",
  "refuses",
  "change",
  "changes",
  "repeat",
  "repeats",
  "struggle",
  "struggles",
  "finish",
  "finishes",
  "finished",
  "support",
  "supports",
  "measured",
  "measure",
  "measures",
  "protect",
  "protects",
  "have",
]);

function wordToken(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z']/g, "");
}

function isFiniteVerb(raw: string): boolean {
  return FINITE_VERBS.has(wordToken(raw));
}

function startsWithIntro(text: string): boolean {
  const lower = text.toLowerCase().trim();
  return INTRO_PHRASES.some((phrase) => lower === phrase || lower.startsWith(`${phrase} `) || lower.startsWith(`${phrase},`));
}

function startsWithSubordinate(text: string): boolean {
  const trimmed = text.trim();
  if (/^(even though|even if)\b/i.test(trimmed)) return true;
  const first = wordToken(trimmed.split(/\s+/)[0] ?? "");
  return SUBORDINATE.has(first);
}

function hasFiniteVerb(text: string): boolean {
  return text.split(/\s+/).some((word) => isFiniteVerb(word));
}

function leftIsIndependentClause(left: string): boolean {
  const trimmed = left.trim();
  if (!trimmed || startsWithIntro(trimmed) || startsWithSubordinate(trimmed)) return false;
  if (!hasFiniteVerb(trimmed)) return false;
  const hasSubject =
    /\b(i|you|he|she|it|we|they|there|this|that|these|those)\b/i.test(trimmed) ||
    /\b(the|a|an|my|our|their|his|her|its|your)\s+[a-z]/i.test(trimmed) ||
    /^[A-Z][a-z]+/.test(trimmed);
  return hasSubject;
}

function rightIsIndependentClause(right: string): boolean {
  const trimmed = right.trim().replace(/[.!?]+$/, "");
  if (!trimmed || startsWithIntro(trimmed) || startsWithSubordinate(trimmed)) return false;
  const words = trimmed.split(/\s+/);
  if (words.length < 2) return false;
  const first = wordToken(words[0] ?? "");
  if (!first || COORDINATING.has(first) || SUBORDINATE.has(first) || DETERMINERS.has(first) && words.length < 3) {
    if (COORDINATING.has(first) || SUBORDINATE.has(first)) return false;
  }
  let verbStart = 1;
  if (DETERMINERS.has(first)) {
    verbStart = 2;
  } else if (!PRONOUNS.has(first) && !/^[a-z]+$/.test(first)) {
    return false;
  } else if (!PRONOUNS.has(first) && !/^[a-z]{3,}$/.test(first)) {
    return false;
  }
  const window = words.slice(verbStart, verbStart + 3);
  return window.some((word) => isFiniteVerb(word));
}

function commaSplice(sentence: string): boolean {
  const trimmed = sentence.replace(/\s+/g, " ").trim();
  if (startsWithIntro(trimmed) || startsWithSubordinate(trimmed)) return false;
  const parts = trimmed.split(",");
  if (parts.length < 2) return false;
  for (let i = 0; i < parts.length - 1; i++) {
    const left = parts.slice(0, i + 1).join(",");
    const right = parts.slice(i + 1).join(",");
    if (leftIsIndependentClause(left) && rightIsIndependentClause(right)) return true;
  }
  return false;
}

function independentClauseCount(words: string[]): number {
  let count = 0;
  for (let i = 0; i < words.length - 1; i++) {
    const token = wordToken(words[i] ?? "");
    if (!token || COORDINATING.has(token) || SUBORDINATE.has(token) || DETERMINERS.has(token)) continue;
    if (!PRONOUNS.has(token) && !/^[a-z]{3,}$/.test(token)) continue;
    const previous = wordToken(words[i - 1] ?? "");
    if (previous && (SUBORDINATE.has(previous) || DETERMINERS.has(previous) || previous === "even")) continue;
    const window = words.slice(i + 1, i + 4);
    if (!window.some((word) => isFiniteVerb(word))) continue;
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
  if (wordCount >= 20 && /[^.!?"')\]]$/.test(trimmed) && hasFiniteVerb(trimmed)) {
    return "sentence may be missing end punctuation";
  }
  if (/;;|,,|\.\.(?!\.)/.test(trimmed)) return "repeated punctuation";
  if (/\s+[,.;]/.test(trimmed)) return "punctuation spacing";
  return null;
}

function formatMechanicsQuote(issue: string, sentence: string): string {
  return `Mechanics: ${issue} in "${sentence.trim()}"`;
}

/** Whole-sentence quote when a concrete mechanics issue exists; clean copy only at high scores. */
export function mechanicsNoteFromDraftTexts(
  drafts: Record<string, string | null | undefined>,
  options?: { scorePercent?: number; allowReadClean?: boolean },
): string {
  const scorePercent = options?.scorePercent ?? 100;
  const allowReadClean = options?.allowReadClean ?? scorePercent >= 85;
  for (const text of Object.values(drafts)) {
    if (!text?.trim()) continue;
    for (const sentence of splitSentences(text)) {
      const issue = detectMechanicsIssue(sentence);
      if (!issue) continue;
      const quoted = sentence.trim();
      if (quoted.length < 10) continue;
      return formatMechanicsQuote(issue, quoted);
    }
  }
  if (allowReadClean && scorePercent >= 85) return MECHANICS_READ_CLEAN_MESSAGE;
  return MECHANICS_LOW_SCORE_NO_ISSUE_MESSAGE;
}

/** Strength line for Mechanics — never repeats the quoted gap sentence. */
export function mechanicsWorksFromDraftTexts(
  drafts: Record<string, string | null | undefined>,
  missingNote: string,
): string {
  const missingQuote = missingNote.match(/"([^"]+)"/)?.[1]?.trim();
  for (const text of Object.values(drafts)) {
    if (!text?.trim()) continue;
    for (const sentence of splitSentences(text)) {
      if (detectMechanicsIssue(sentence)) continue;
      const quoted = sentence.replace(/\s+/g, " ").trim();
      if (quoted.length < 15) continue;
      if (missingQuote && quoted === missingQuote) continue;
      return `A readable sentence: "${quoted}"`.slice(0, 240);
    }
  }
  if (/read clean/i.test(missingNote)) {
    return "Sentences are punctuated consistently on what you wrote.".slice(0, 240);
  }
  return "Several sentences read smoothly even where a small fix would help.".slice(0, 240);
}