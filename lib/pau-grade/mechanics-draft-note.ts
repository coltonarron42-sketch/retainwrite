import { splitSentences } from "@/lib/style/metrics";

function mechanicsIssueInSentence(sentence: string): string | null {
  const trimmed = sentence.replace(/\s+/g, " ").trim();
  if (trimmed.length < 10) return null;
  if (/\s{2,}/.test(sentence)) return "extra spacing";
  if (/(^|\s)i(\s|'|\.\s|,)/.test(trimmed)) return "lowercase i where I may be needed";
  if (/[a-z][.!?]\s+[a-z]/.test(trimmed)) return "a sentence may need capitalization after end punctuation";
  if (/[^.!?"')\]]$/.test(trimmed) && trimmed.split(/\s+/).length >= 8) {
    return "a long sentence may be missing end punctuation";
  }
  if (/;;|,,|\.\.(?!\.)|--{2,}/.test(trimmed)) return "repeated punctuation";
  if (/\s+[,.;]/.test(trimmed) || /[,.;]{2,}/.test(trimmed)) return "punctuation spacing";
  return null;
}

/** Whole-sentence quote only when a concrete mechanics issue exists. */
export function mechanicsNoteFromDraftTexts(drafts: Record<string, string | null | undefined>): string {
  for (const text of Object.values(drafts)) {
    if (!text?.trim()) continue;
    for (const sentence of splitSentences(text)) {
      const issue = mechanicsIssueInSentence(sentence);
      if (!issue) continue;
      const quoted = sentence.trim();
      if (quoted.length < 10) continue;
      return `Mechanics: ${issue} in "${quoted}"`;
    }
  }
  return "Mechanics read clean on what you wrote.";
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
      const quoted = sentence.trim();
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