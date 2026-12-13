// SOP: coaching only, never generate submission text
import { humanizeFlagLabels } from "@/lib/flow-checks/reasons";

export type FlagExplainInput = {
  type: string;
  reason: string;
  structureNote?: string | null;
  suggestion?: string | null;
  prev?: string | null;
  next?: string | null;
  context?: { prev?: string | null; current?: string; next?: string | null };
};

export const FLAG_ASK_SYSTEM =
  'You are Professor Pau coaching a student during Flow Checks. Coaching only: never write, rewrite, or supply a replacement sentence, word, phrase, or starter wording for the student. Answer the student\'s message using the flag\'s plain-English flag_label, reason, flagged sentence, surrounding context, structure note, suggestion, and paper_context. Use the "Recent conversation" lines in paper_context to stay grounded in earlier turns. For a recall question (such as "what did I ask" or "why did I say..."), answer in one or two sentences by quoting or paraphrasing the student\'s own earlier words and Pau\'s earlier reply instead of re-explaining the flag. For a personal or reflective statement, briefly name what the student shared, connect it to the flagged sentence, and ask one question that leads back to their own wording. For a request for a word, phrase, or starter (including a bridge word or connector), answer that word-level coaching ask first even when viewing a citation or thesis flag: never give, quote, or list any specific connector word, transition word, phrase, or starter; coach only with relationship families (addition, contrast, cause and effect, example, sequence, and concession), tell the student to try a candidate word of their own between the two sentences and read both sentences aloud together to test whether the relationship fits what they mean, and ask one focused question about which relationship links the two sentences. Otherwise explain clearly why this spot was flagged and what the student can check or adjust in their own words. Always refer to the flag in plain language (never output raw internal code names or underscore labels). Never talk about the Formatting step, title pages, or bibliography setup. Keep your reply to 1-2 short plain paragraphs and at most 1 brief follow-up question. Return JSON {"paras": string[]}.';

export const FLAG_NEUTRAL_FALLBACK =
  "Look at why this sentence was flagged, then adjust the wording in your own words. Which part feels clearest to change first?";

const FLAG_WHOLE_PROSE_WRITE =
  /\bfor me\b|\b(?:write|draft|rewrite|compose|type up)\s+(?:me\s+)?(?:the|my|this|that|an?|it|one)\s+(?:\w+\s+){0,2}(?:sentence(?!\s+starter)|paragraph|thesis|intro(?:duction)?|conclusion|essay|paper|section|body)\b|\b(?:give|send|hand|show)\s+me\s+(?:the|my|an?|a full|a whole|this|that)\s+(?:whole\s+|full\s+)?(?:sentence(?!\s+starter)|paragraph|thesis|intro(?:duction)?|conclusion|essay|paper|section|body)\b/i;

const FLAG_WORD_OR_STARTER_ASK =
  /\b(?:word|words|phrase|phrases|starter|starters|connector|connectors|lead-?in|bridge\s+opening|transition\s+opening)\b/i;

const FLAG_HELP_COACHING_ASK =
  /\bhelp\s+me\s+(?:make|fix|improve|clarify|connect|tighten|strengthen|bridge)\s+(?:this|my|the)\s+(?:sentence|line|bridge|transition|claim|part)\b/i;

const PERSONAL_REFLECTIVE_RE =
  /\b(?:i care|my grandmother|my grandfather|my mom|my dad|my mother|my father|my sister|my brother|my family|personal|to me|in my life|changed how i see|because my|because i)\b/i;

const CORE_BRIDGE_WORDS =
  "however|therefore|moreover|furthermore|consequently|meanwhile|although|nonetheless|nevertheless|for example|for instance|in addition|on the other hand|as a result|as a consequence|in contrast|by contrast|on the contrary|similarly|likewise|conversely|additionally|subsequently|in particular|specifically|even though|whereas|to begin with|for starters|at the same time|thus|hence|besides|instead(?!\\s+of\\b)";

const SHORT_BRIDGE_WORDS =
  "yet|still|though|while|since|because|first|second|third|next|finally|also|then|so|but";

const QUOTED_BRIDGE_RE = new RegExp(
  `["'“‘](?:${CORE_BRIDGE_WORDS}|${SHORT_BRIDGE_WORDS})[,;:!?]?["'”’]`,
  "i",
);

const SUGGESTED_CORE_BRIDGE_RE = new RegExp(
  `\\b(?:start(?:ing)?|open(?:ing)?|begin(?:ning)?|lead(?:ing)?|bridge|connect|try(?:ing)?|us(?:e|ing)|pick(?:ing)?|add(?:ing)?|say(?:ing)?|put(?:ting)?|like|such as|consider|word|starter|connector|phrase)\\b[^.?!\\n]{0,28}\\b(?:${CORE_BRIDGE_WORDS})\\b`,
  "i",
);

const DIRECT_SHORT_BRIDGE_RE = new RegExp(
  `\\b(?:start(?:ing)?\\s+with|open(?:ing)?\\s+with|begin(?:ning)?\\s+with|lead(?:ing)?\\s+with|(?:try|use|pick|add)\\s+(?:the\\s+word|a\\s+word\\s+like|a\\s+connector\\s+like))\\s+["'“‘]?(?:${SHORT_BRIDGE_WORDS})\\b`,
  "i",
);

export function isFlagWordOrStarterAsk(message: string): boolean {
  const clean = message.replace(/\s+/g, " ").trim();
  return FLAG_WORD_OR_STARTER_ASK.test(clean) && !FLAG_WHOLE_PROSE_WRITE.test(clean);
}

export function isFlagCoachingAsk(message: string): boolean {
  const clean = message.replace(/\s+/g, " ").trim();
  if (isFlagWordOrStarterAsk(clean)) return true;
  return FLAG_HELP_COACHING_ASK.test(clean) && !FLAG_WHOLE_PROSE_WRITE.test(clean);
}

export function containsSuppliedBridgeWord(text: string): boolean {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return false;
  return (
    QUOTED_BRIDGE_RE.test(clean) ||
    SUGGESTED_CORE_BRIDGE_RE.test(clean) ||
    DIRECT_SHORT_BRIDGE_RE.test(clean)
  );
}

export function explainFlag(flag: FlagExplainInput, question?: string): string {
  const reason = humanizeFlagLabels(flag.reason.trim().replace(/[.!?]+$/, ""));
  const note = humanizeFlagLabels((flag.structureNote ?? flag.suggestion ?? "").trim().replace(/[.!?]+$/, ""));
  const asksSkip = Boolean(question && /\bskip\b/i.test(question));
  const skipCue = asksSkip ? " You can choose Skip if you want to leave this sentence as written." : "";
  const extra = note && note.toLowerCase() !== reason.toLowerCase() ? ` ${note}.` : "";

  if (question && isFlagWordOrStarterAsk(question)) {
    return humanizeFlagLabels(
      `Rather than giving you a word to paste in, look at the relationship between your two sentences: addition, contrast, cause and effect, example, sequence, or concession. Pick a candidate word of your own, place it between the two sentences, and read both aloud together to hear whether the link matches what you mean (for this flagged spot: ${reason}). Which relationship links these two sentences?${skipCue}`,
    );
  }

  const isPersonal = Boolean(question && !question.trim().endsWith("?") && PERSONAL_REFLECTIVE_RE.test(question));
  if (isPersonal) {
    return humanizeFlagLabels(
      `I hear why this matters to you, and I noted it here (nothing from this box is saved as a sentence). For this flagged spot: ${reason}.${extra} How do you want to reflect that perspective in your own wording?${skipCue}`,
    );
  }

  if (flag.type === "citation_count") {
    return humanizeFlagLabels(
      `This flag is about source coverage: ${reason}.${extra} Check which claim in your draft could point to another required or scholarly source in your own words.${skipCue}`,
    );
  }
  if (flag.type === "citation_claim") {
    return humanizeFlagLabels(
      `This flag points to a specific claim that needs backing: ${reason}.${extra} Name the source or study that supports this sentence in your own words.${skipCue}`,
    );
  }
  if (flag.type === "thesis_support") {
    return humanizeFlagLabels(
      `This flag checks how this sentence backs up your main claim: ${reason}.${extra} Look at how this detail supports your paper's central point, then revise in your own words.${skipCue}`,
    );
  }
  if (flag.type === "transition") {
    const prevLine = flag.context?.prev ?? flag.prev ?? "";
    const nextLine = flag.context?.next ?? flag.next ?? "";
    const neighbor = prevLine.trim()
      ? " Look at the sentence right before this one and signal how the two ideas connect."
      : nextLine.trim()
        ? " Look at the sentence right after this one and signal how the two ideas connect."
        : "";
    return humanizeFlagLabels(
      `This flag is about the bridge into this sentence: ${reason}.${extra}${neighbor} Revise the connection in your own words.${skipCue}`,
    );
  }
  if (flag.type === "repeated_idea") {
    return humanizeFlagLabels(
      `This flag notes an idea that overlaps with an earlier line: ${reason}.${extra} Decide whether to add a fresh detail here or tighten it in your own words.${skipCue}`,
    );
  }
  if (flag.type === "choppy_order") {
    return humanizeFlagLabels(
      `This flag is about sentence order and flow with the surrounding lines: ${reason}.${extra} Rework the order or phrasing in your own words so the steps read smoothly.${skipCue}`,
    );
  }
  if (flag.type === "logic_fit") {
    return humanizeFlagLabels(
      `This flag checks the reasoning step in this sentence: ${reason}.${extra} Clarify how your evidence leads to this point in your own words.${skipCue}`,
    );
  }
  if (flag.type === "intro_conclusion") {
    return humanizeFlagLabels(
      `This flag compares what your opening promises with how your closing wraps up: ${reason}.${extra} Adjust the sentence in your own words so both ends match.${skipCue}`,
    );
  }
  return humanizeFlagLabels(
    `This flag is about the highlighted sentence: ${reason}.${extra} Update it in your own words when you are ready.${skipCue}`,
  );
}
