import { splitSentences } from "@/lib/style/metrics";

export const MECHANICS_READ_CLEAN_MESSAGE = "Mechanics read clean on what you wrote.";
export const MECHANICS_LOW_SCORE_NO_ISSUE_MESSAGE =
  "Pau scored mechanics lower; proofread sentence by sentence for punctuation and run-ons.";

const COMMON_MISSPELLINGS =
  /\b(recieve|occured|definately|seperate|goverment|accomodate|neccessary|beleive|wierd)\b/i;

function mechanicsIssueInSentence(sentence: string): string | null {
  const trimmed = sentence.replace(/\s+/g, " ").trim();
  if (trimmed.length < 10) return null;
  if (/\s{2,}/.test(sentence)) return "extra spacing";
  if (COMMON_MISSPELLINGS.test(trimmed)) return "possible spelling mistake";
  if (/\b(\w+)\s+\1\b/i.test(trimmed)) return "a word appears twice in a row";
  if (/^[a-z]/.test(trimmed) && !/^i['\s]/i.test(trimmed)) {
    return "sentence may need a capital letter at the start";
  }
  if (/(^|\s)i(\s|'|\.\s|,)/.test(trimmed)) return "lowercase i where I may be needed";
  if (/[a-z][.!?]\s+[a-z]/.test(trimmed)) return "a sentence may need capitalization after end punctuation";
  if (/,\s*(and|but|or|so|yet|for|nor|because|although|while|when|if)\s+/i.test(trimmed)) {
    // has coordinating/subordinating after comma — less likely pure splice
  } else if (/,\s+(I|you|he|she|they|we|it|there|[A-Z][a-z]+)\s+\w+/i.test(trimmed)) {
    const words = trimmed.split(/\s+/).length;
    if (words >= 12) return "a comma may be joining two sentences (comma splice)";
  }
  const wordCount = trimmed.split(/\s+/).length;
  if (wordCount >= 32 && /[^.!?"')\]]$/.test(trimmed)) {
    return "a very long sentence may be a run-on — try splitting it";
  }
  if (/[^.!?"')\]]$/.test(trimmed) && wordCount >= 8) {
    return "sentence may be missing end punctuation";
  }
  if (/;;|,,|\.\.(?!\.)|--{2,}/.test(trimmed)) return "repeated punctuation";
  if (/\s+[,.;]/.test(trimmed) || /[,.;]{2,}/.test(trimmed)) return "punctuation spacing";
  return null;
}

function formatMechanicsQuote(issue: string, sentence: string): string {
  return `Mechanics: ${issue} in "${sentence.trim()}"`;
}

/** Whole-sentence quote when a concrete mechanics issue exists; clean copy only at high scores. */
export function mechanicsNoteFromDraftTexts(
  drafts: Record<string, string | null | undefined>,
  options?: { scorePercent?: number },
): string {
  const scorePercent = options?.scorePercent ?? 100;
  for (const text of Object.values(drafts)) {
    if (!text?.trim()) continue;
    for (const sentence of splitSentences(text)) {
      const issue = mechanicsIssueInSentence(sentence);
      if (!issue) continue;
      const quoted = sentence.trim();
      if (quoted.length < 10) continue;
      return formatMechanicsQuote(issue, quoted);
    }
  }
  if (scorePercent >= 85) return MECHANICS_READ_CLEAN_MESSAGE;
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
      if (mechanicsIssueInSentence(sentence)) continue;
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