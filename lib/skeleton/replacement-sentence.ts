// SOP: coaching only, never generate submission text

/** Pau asks to confirm before a full student sentence replaces the Skeleton line. */
export const SENTENCE_REPLACE_CONFIRM = "Use this as your new sentence?";

const HELP_OPENERS =
  /^(what|how|why|when|where|who|can you|could you|would you|should i|is this|does this|do i|help me|explain)\b/i;

/** True when the student likely pasted a full rewrite, not a chat question to Pau. */
export function readsAsFullReplacementSentence(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length < 12) return false;
  if (!/[.!?]$/.test(t)) return false;
  const words = t.split(/\s+/).filter(Boolean);
  if (words.length < 5) return false;
  if (/\?$/.test(t) && HELP_OPENERS.test(t)) return false;
  if (/^(yes|no|not yet|ok|okay|sure|thanks|thank you)\.?$/i.test(t)) return false;
  return true;
}