/**
 * Is the student's message content for their paper, or something said TO the
 * coach? (QA 10:38: "Ask me some probing questions please." was saved as a
 * stance note, passed the logic check and was prefilled into Stage 3.)
 * A request or a question to Pau is answered and is NEVER saved as a note.
 * The model decides when it can; these rules are the fallback and the fast path.
 * // SOP: coaching only, never generate submission text
 */
import { looksLikeLogicClaim } from "@/lib/coaching/logicCheck";
import { sectionInSentence } from "@/lib/copy/name-case";
import { wordCount } from "@/lib/utils";
import { guardOwnedReply, isContentQuestion } from "@/lib/coach/answer";

export type StanceIntent = "content" | "request_probe" | "request_help" | "question" | "content_question";

const PROBE =
  /\b(ask me|quiz me|probe me|probing questions?|(some|a few|more) questions|questions? (for|to) me|interview me|walk me through|you ask|can you ask|could you ask|give me (some )?questions)\b/i;
const HELP =
  /^(help|help me|i need help|can you help|could you help|please help|i'?m stuck|i am stuck|stuck|i (don'?t|do not) know (what|where|how)( to (say|write|start|put))?|not sure (what|where|how) to (say|write|start)|where do i start|how do i start|what (should|do) i (write|say|put)|you (pick|choose|decide)|just tell me|i have no idea|no idea|idk|i (still )?(don'?t|do not) know\b|i('?m| am) (lost|confused)|this is (hard|confusing|too hard))\b/i;
const QUESTION_TO_COACH =
  /^(what|huh|wait|sorry|um+|hm+)?[\s,]*(what (do|did) you mean|what does that mean|what does (this|that|it) mean|i (don'?t|do not) (get|understand)( it| this| that| the question)?|can you explain|could you explain|explain (that|this|please)|what('?s| is) (a|an|the) (lead|angle|logic check|section|probe|stance|outline)|what are you asking|what am i supposed to (do|write|say)|what should i do( here| now)?|do i (have to|need to)|is that (ok|okay|right)|why\??$|what\??$|huh\??$|meaning\??)/i;

/** "Can you find me research on how Nadella led change?": a lookup she answers, never a note (QA 3:51 suite: under load the
 * model check timed out and the rule fallback saved the request as their Body note). */
const LOOKUP_REQUEST =
  /^(?:(?:can|could|would|will) you|please|pls)?\s*(?:please\s+)?(?:find|look up|search(?: for)?|get|pull(?: up)?|dig up|show)\s+(?:me\s+)?(?:some\s+|any\s+|a\s+few\s+)?(?:research|sources?|studies|study|articles?|evidence|info(?:rmation)?|data|stats|statistics)\b/i;

/** "Can you just write my intro?": a request for their sentences. She declines warmly and coaches instead. */
export const WRITE_REQUEST =
  /\b(?:(?:can|could|would|will) you|please|just|pls)\b[^.?!]{0,30}\b(?:write|draft|do|make|finish|type)\b[^.?!]{0,25}\b(?:my|the|this|an?|it)\b[^.?!]{0,25}\b(?:intro(?:duction)?|paragraph|paper|essay|conclusion|thesis|section|sentence|outline|body|for me)\b|\bwrite (?:it|this|that|my|the|a|an)(?: \w+){0,2} for me\b/i;

/**
 * QA 5:51 PM / 6:15 PM: the shared write-it-for-me detector. "Just give me the intro paragraph",
 * "Write my body paragraph about Walton", "draft a conclusion", "send me my thesis".
 */
const PART = "(?:intro(?:duction)?(?: paragraph)?|paragraph|conclusion(?: paragraph)?|thesis(?: statement)?|body(?: paragraph)?|sentence|section|essay|paper|topic sentence|opening|closing)s?";
const GIVE_REQUEST = new RegExp(
  `^(?:(?:can|could|would|will) you\\s+|please\\s+|pls\\s+|ok(?:ay)?,?\\s+|so,?\\s+|now,?\\s+|hey,?\\s+|just\\s+)*(?:(?:give|send|hand|show)\\s+me|(?:write|draft|compose|type up)(?:\\s+me)?)\\s+(?:the|my|an?|a full|a whole|your|this|that|one|our)?\\s*(?:\\w+\\s+){0,2}${PART}\\b`,
  "i",
);
const WRITE_ABOUT_FOR_ME = /\b(?:write|draft)\b[^.?!]{0,60}\bfor me\b/i;
const TEACHING = /\b(example|examples|sample|what (?:a|an) good|how (?:to|do i|should i))\b/i;

export function isWriteRequest(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  if (WRITE_REQUEST.test(t)) return true;
  // "Show me an example outline line" / "give me an example sentence" is teaching, not their part.
  return (GIVE_REQUEST.test(t) || WRITE_ABOUT_FOR_ME.test(t)) && !TEACHING.test(t);
}

/** What part they asked for ("body paragraph", "introduction", "thesis"), else the section's own name. */
function askedPart(text: string, sectionTitle: string): string {
  const t = text.toLowerCase();
  if (/thesis/.test(t)) return "thesis";
  if (/\bintro/.test(t)) return "introduction";
  if (/conclusion/.test(t)) return "conclusion";
  if (/\bbody\b/.test(t)) return "body paragraph";
  if (/topic sentence/.test(t)) return "topic sentence";
  if (/paragraph/.test(t)) return "paragraph";
  if (/sentence/.test(t)) return "sentence";
  return sectionInSentence(sectionTitle || "this section");
}

/** "…about Walton" / "…on Sam Walton's profit sharing": the subject they named, if any. */
function aboutWhat(text: string): string | null {
  const m = text.match(/\b(?:about|on)\s+([^.?!,]{2,50}?)(?:\s+(?:for me|please|pls|now|real quick))*\s*[.?!]*$/i);
  const x = m?.[1]?.trim() ?? "";
  if (!x || /^(?:it|this|that|them|my|the topic|my topic|leadership|what|how)$/i.test(x)) return null;
  return x;
}

/** The decline for any write-it-for-me request (thesis, intro, body, conclusion, paragraph, sentence): one question. */
export function writeRequestReply(sectionTitle: string, text = ""): string[] {
  const asked = askedPart(text, sectionTitle);
  const about = aboutWhat(text);
  const q =
    asked === "thesis"
      ? "What's your answer to the prompt, in one plain sentence?"
      : about
        ? `What's the one thing you want that ${asked} to show about ${about}?`
        : asked === "introduction"
          ? "What's your answer to the prompt, in one plain sentence?"
          : asked === "conclusion"
            ? "If a reader remembers one thing from your paper, what should it be?"
            : /paragraph|sentence/.test(asked)
              ? `What's the main point that ${asked} has to make?`
              : (probingQuestions({ title: sectionTitle || "section" })[1] ?? "What's your main point here?");
  return [`That part's yours to write, and it'll sound like you because of it. I'll help you figure out what your ${asked} says, though. ${q}`];
}

/** Rule fallback. Long, substantive text is content even if it mentions "questions". */
export function rulesStanceIntent(text: string): StanceIntent {
  const t = text.trim().replace(/\s+/g, " ");
  if (!t) return "content";
  const words = wordCount(t);
  if (words > 30) return "content";
  if (QUESTION_TO_COACH.test(t) || isWriteRequest(t)) return "question";
  if (LOOKUP_REQUEST.test(t)) return "content_question";
  // A content or teaching question (QA 11/23: "what are the leadership styles?"): she answers it.
  if (isContentQuestion(t)) return "content_question";
  if (PROBE.test(t) && words <= 20) return "request_probe";
  if (HELP.test(t)) return "request_help";
  // A short question that is about the conversation, not the topic.
  if (/\?$/.test(t) && words <= 12 && /\b(you|your|pau ?pau|this section|this step|this question|here)\b/i.test(t) && !/\b(i think|i believe|my point)\b/i.test(t)) {
    return "question";
  }
  return "content";
}

/** Plain content needs no model call: longer statements with no coach cue. */
export function needsModel(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  const rules = rulesStanceIntent(t);
  if (rules !== "content") return true;
  // A logic claim is judged by the rules. A model must not turn it into a question and skip the card.
  if (looksLikeLogicClaim(t)) return false;
  return wordCount(t) <= 14 || /\?\s*$/.test(t);
}

export const STANCE_INTENT_SYSTEM = `You classify ONE message a student typed into a writing coach's chat while working on a section of their paper.
Return "content" when the message is the student's own idea, claim, example, note or source for the paper (even if it is short, unsure, or phrased as a question about the TOPIC).
Return "request_probe" when they ask the coach to ask them questions or interview them.
Return "request_help" when they ask the coach for help, an example, or to choose/decide for them, or say they are stuck.
Return "question" when they ask the coach what something means or what to do (a question about the conversation, not the topic).
Return "content_question" when they ask the coach for facts, explanations or examples about the topic, the course material or how a good section/line works ("what are the leadership styles?", "examples of leaders?", "show me an example outline line").
Never write any of the paper. Answer only with JSON.`;

export const STANCE_INTENT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: { intent: { type: "string", enum: ["content", "request_probe", "request_help", "question", "content_question"] } },
  required: ["intent"],
} as const;

export function parseStanceIntent(raw: unknown): StanceIntent | null {
  const v = (raw as { intent?: unknown } | null)?.intent;
  return v === "content" || v === "request_probe" || v === "request_help" || v === "question" || v === "content_question" ? v : null;
}

/**
 * Final call: the rules win when they see a clear coach request (a model
 * "content" there would save a request as a note); otherwise the model wins.
 */
export function finalStanceIntent(model: StanceIntent | null, rules: StanceIntent): StanceIntent {
  if (rules !== "content") return rules;
  return model ?? rules;
}

export type IntentTurn = "teach_card" | "mirror" | "probe" | "name_lead" | "pick_lead" | "outline" | "choice";

const UNSURE =
  /^(?:(?:um+|uh+|hmm+|well)[, ]+)*(?:not sure|i(?:['’]m| am) not sure|im not sure|unsure|i(?:['’]m| am) unsure|idk|i don['’]?t know|i do not know|i dont know|no idea|i have no idea|whatever)(?:\s+(?:what|where|how|really)(?:\s+to\s+(?:say|write|start|put|do))?)?[.!? ]*$/i;

/** "not sure" / "idk": too thin to be their claim, and not a logic proof. */
export function unsureReply(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  return Boolean(t) && t.length <= 40 && UNSURE.test(t);
}

/**
 * Teach, then ask. Options about the section, then their own idea.
 * Never a note in the student's voice and never a finished claim.
 */
export function unsureTeachAsk(title: string): string[] {
  const part = sectionInSentence(title || "this section");
  return [
    `A claim in ${part} can show one of these: a program, a change, or a result. Which of those is closest to what you want to say?`,
    "What's your idea, in your own words?",
  ];
}

/** The generic unsure teach. It is not a section-specific lesson and is not stored. */
export function unsureStoredLesson(title: string): { concept: string; parts: string[]; definition: string } {
  const part = sectionInSentence(title || "this section");
  return {
    concept: "A claim",
    parts: ["a program", "a change", "a result"],
    definition: `A claim in ${part} shows a program, a change, or a result.`,
  };
}

/** A lesson from this section's own job. The concept reads inside "how X works". */
export function jobStoredLesson(job: string): { concept: string; parts: string[]; definition: string } | null {
  const need = String(job ?? "").replace(/\s+/g, " ").trim().replace(/\.+$/, "");
  if (need.length < 12 || /assigned concept/i.test(need) || /^this part has to make one point clear$/i.test(need)) return null;
  const concept = need.replace(/^(A|An|The)\b/, (word) => word.toLowerCase());
  return {
    concept,
    parts: [need],
    definition: `${concept} is what this section has to make clear.`,
  };
}

/** Teach the section's job, then ask. Not a lock, and not a sentence for their paper. */
export function jobTeachAsk(title: string, job: string): string[] {
  const part = sectionInSentence(title || "this section");
  const need = String(job ?? "").replace(/\s+/g, " ").trim();
  const teach = need && !/assigned concept/i.test(need)
    ? `${need} That's what ${part} has to make clear.`
    : `This part has to make one point clear.`;
  return [teach, "What's your idea, in your own words?"];
}

const TEACH_OPTION: Record<string, string> = {
  program: "a program",
  "a program": "a program",
  change: "a change",
  "a change": "a change",
  result: "a result",
  "a result": "a result",
};

/** "a program" picks one of the options Pau just offered. It is not off-task. */
export function pickedTeachOption(text: string): string | null {
  const t = text.replace(/\s+/g, " ").trim().toLowerCase().replace(/[.!?]+$/, "");
  return TEACH_OPTION[t] ?? null;
}

/** Their direction, then a question for the idea in their own words. */
export function directionAsk(option: string): string {
  const name = option.replace(/\s+/g, " ").trim() || "that";
  const lead = name.charAt(0).toUpperCase() + name.slice(1);
  return `${lead} is a direction. What's your idea about that, in your own words?`;
}

/** Coaching questions for the section (never sentences for the paper). */
export function probingQuestions(section: { title: string; needs?: string | null }): string[] {
  const part = sectionInSentence(section.title);
  const yours = part.startsWith("your ");
  if (/intro/.test(part)) {
    return [
      "What's the one thing a reader should know before your argument starts?",
      "What's your answer to the prompt, in one plain sentence?",
      "What moment, fact or example could pull a reader in?",
    ];
  }
  if (/conclu/.test(part)) {
    return [
      "If a reader remembers one thing from your paper, what should it be?",
      "Why does your answer matter beyond this class?",
      "What question does your paper leave open?",
    ];
  }
  return [
    yours ? `What's the main point ${part} has to prove?` : `What's the main point of ${part}?`,
    "What example, source or moment shows it best?",
    "What would someone who disagrees say, and how would you answer?",
  ];
}

/** Her ask under the probing questions she just gave (replaces the opening ask, so it isn't repeated). */
export const ASIDE_FOLLOW_UP = "Answer that in your own words, or tell me the idea you already have.";

/** Stage 3: her ask after an answer (the opener isn't repeated). */
export const OUTLINE_FOLLOW_UP = "When you're ready, put your notes into short outline lines in the box, or tap Keep my notes.";

/** Her next ask after any aside, so the opener question is never repeated. */
export function asideFollowUp(intent: StanceIntent | undefined, sectionTitle: string): string {
  if (intent === "request_probe" || intent === "request_help") return ASIDE_FOLLOW_UP;
  return `When you're ready, tell me your idea for ${sectionInSentence(sectionTitle)} in your own words.`;
}

/** Pau's reply to a request or question. It rides inside her current turn. */
export function intentReply(intent: StanceIntent, ctx: { turn: IntentTurn; section: { title: string; needs?: string | null }; text?: string }): string[] {
  const safe = (lines: string[]) => guardOwnedReply(lines, unsureTeachAsk(ctx.section.title));
  if (ctx.text && isWriteRequest(ctx.text)) return safe(writeRequestReply(ctx.section.title, ctx.text));
  const qs = probingQuestions(ctx.section);
  // QA 1:11 AM #5: one question per turn (never a numbered list of three); another comes on request.
  const one = qs[0] ?? "What's the one thing this part needs to say?";
  switch (intent) {
    case "request_probe":
      return safe([`Sure. Let's start with one for ${sectionInSentence(ctx.section.title)}: ${one}`]);
    case "request_help":
      return safe([`Happy to help. Start small: you don't need the whole section, just one idea. ${one}`]);
    case "question": {
      const what =
        ctx.turn === "name_lead" || ctx.turn === "pick_lead"
          ? "I'm asking which source, person or example you want to look into for this section. You'll check it yourself later."
          : ctx.turn === "choice"
            ? `I'm checking that you're happy with this idea for ${sectionInSentence(ctx.section.title)}. Tap one of the choices in my message to keep going; you can change it later.`
          : ctx.turn === "outline"
            ? "I'm asking you to put your notes for this section into short outline lines, one point per line, in your own words."
            : `I'm asking what you want ${sectionInSentence(ctx.section.title)} to say. One or two sentences in your own words is plenty.`;
      return safe([`${what} If you'd like, say "ask me questions" and I'll walk you through it.`]);
    }
    case "content_question":
      return safe(["I couldn't pull my answer together just now. Ask me again in a sec, or tell me what you already know about it."]);
    default:
      return [];
  }
}
