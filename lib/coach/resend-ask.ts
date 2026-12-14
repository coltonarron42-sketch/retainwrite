/**
 * #475: the student asks to hear earlier content again ("send me the exact wording", "say that again").
 * Such a message is said TO Pau, never an idea of theirs, and the answer to it is that earlier content.
 * // SOP: coaching only, never generate submission text
 */

const LEAD = "(?:(?:can|could|would|will) you |please |pls |hey |so |ok(?:ay)? |now |just )*";
const RESEND_ASK = new RegExp(
  `^${LEAD}(?:(?:re-?send|repeat)(?: me)?(?: (?:that|it|this|the|my|your|what|again)\\b|(?= *(?:please|pls)?[.!?]* *$))|say (?:that|it|this)(?: \\w+){0,2} again\\b|(?:send|give|show|tell)(?: me)? (?:the |that |those |my |your )?(?:exact |same )?(?:wording|words|sentence|line|version)\\b|what (?:did|was) (?:i|you) (?:say|wrote|write)\\b)`,
  "i",
);

export function isResendAsk(message: string): boolean {
  const t = message.replace(/\s+/g, " ").trim();
  if (!t || t.split(" ").length > 14) return false;
  return RESEND_ASK.test(t);
}

const flat = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The earlier content a resend ask points at: what the student last gave that is on the page, else Pau's last reply. */
export function earlierContentFor(input: {
  message: string;
  savedTexts: string[];
  lastPauReply: string | null;
}): string[] {
  const asksPau = /\b(?:you|your)\b/i.test(input.message) && !/\b(?:i|my|me)\b/i.test(input.message);
  if (!asksPau && input.savedTexts.length) return input.savedTexts;
  return input.lastPauReply ? [input.lastPauReply] : input.savedTexts;
}

/** True when the reply gives back at least one piece of that earlier content. */
export function replyReturnsContent(reply: string[], content: string[]): boolean {
  const r = flat(reply.join(" "));
  return content.some((c) => {
    const f = flat(c);
    if (!f) return false;
    if (r.includes(f)) return true;
    // A long earlier reply may come back shortened: most of its words are enough.
    const words = f.split(" ").filter((w) => w.length >= 4);
    return words.length >= 6 && words.filter((w) => r.includes(w)).length / words.length >= 0.7;
  });
}
