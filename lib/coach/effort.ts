/**
 * PC-31 (Colton t207u): reasoning effort per turn. "high" for research and
 * probing turns, "none" for quick acknowledgements and read-backs. A simple
 * classifier keyed on what the student said and the step they're on; the route
 * logs which one it used.
 */
import { isWriteRequest } from "@/lib/stages/stance-intent";

export type TurnIntent =
  | "ack"
  | "readback"
  | "write_request"
  | "research"
  | "summary"
  | "explain"
  | "interview"
  | "story"
  | "lost"
  | "probe"
  | "chat";

/**
 * "low" is the probing tier: measured on the PC-31 preview, grok-4.3 at "high" took 15 s+ on a plain
 * story/interview turn (over the chat's wait), so probing turns without tools run at "low" and research
 * turns (web search) keep "high". The realtime voice only takes high|none, so it maps low to none.
 */
export type Effort = "high" | "low" | "none";

/** Intent → effort and whether the server-side web search tool is offered. One table, easy to tune. */
export const EFFORT_TABLE: Record<TurnIntent, { effort: Effort; search: boolean }> = {
  ack: { effort: "none", search: false },
  readback: { effort: "none", search: false },
  write_request: { effort: "none", search: false },
  chat: { effort: "none", search: false },
  research: { effort: "high", search: true },
  summary: { effort: "high", search: false },
  explain: { effort: "low", search: false },
  interview: { effort: "low", search: false },
  story: { effort: "low", search: false },
  lost: { effort: "low", search: false },
  probe: { effort: "low", search: false },
};

const ACK = /^\s*(?:yes|yeah|yep|yup|sure|ok(?:ay)?|k|cool|thanks?|thank you|got it|sounds good|perfect|great|nice|right|no|nope|nah|looks good|that'?s right|correct)\b[\s.!,]*(?:thanks?|thank you|sounds good|let'?s go|do it)?[\s.!]*$/i;
export const RESEARCH =
  /\b(?:find|look up|search(?: for)?|research|dig up|pull up)\b[^.?!]{0,60}\b(?:examples?|sources?|studies|study|articles?|evidence|research|data|stats|leaders?|companies|cases?|info(?:rmation)?)\b|\b(?:examples? of|real[- ]world examples?|case stud(?:y|ies)|any sources?|sources? (?:for|on|about)|who(?:'s| is| are) (?:a |some )?(?:good |real |famous )?(?:examples?|leaders?))\b|\b(?:give|show|send|list|share)\b[^.?!]{0,40}\b(?:examples?|sources?)\b(?!\s+(?:sentences?|paragraphs?|thes[ie]s|intro\w*|essays?|conclusions?|outlines?))|\b(?:give|show|send|list) (?:me|us)\b[^.?!]{0,30}\bones\b|\b(?:just|only)\b[^.?!]{0,30}\bexamples?\b(?!\s+(?:sentences?|paragraphs?|thes[ie]s|intro\w*|essays?|conclusions?|outlines?))|\bexamples? (?:only|please|instead)\b|\b(?:any|some|more|other|good|real|famous|better) (?:[\w-]+ )?examples\b(?!\s+(?:sentences?|paragraphs?|thes[ie]s|intro\w*|essays?|conclusions?|outlines?))/i;
export const SUMMARY = /\b(?:summar\w*|catch me up|what do the readings say|key (?:ideas|points) (?:of|from|in) the (?:reading|chapter|article)s?|break down the (?:reading|chapter|article)s?)\b/i;
/** A context ask: confused about the material, or "what does this mean". Not a normal idea. */
export const CONTEXT =
  /\b(?:what (?:does|do) (?:this|that|it) mean|what (?:is|are) (?:this|that) (?:about|saying)|i (?:don'?t|do not) (?:get|understand) (?:this|that|it|the (?:reading|assignment|article|chapter|prompt|rubric|section))|what (?:does|do) the (?:reading|article|chapter|assignment|prompt|rubric) mean|confused about (?:the |this )?(?:reading|assignment|article|chapter|prompt|rubric|section|source)|explain (?:this|that|the reading|the assignment|the article|the chapter|the prompt))\b/i;
const EXPLAIN = /\b(?:what (?:is|are|does|do)|what'?s|explain|how (?:does|do|is)|why (?:does|do|is)|tell me about|difference between|meaning of)\b/i;
const LOST = /\b(?:idk|i don'?t know|no idea(?:\s+yet)?|no clue(?:\s+yet)?|drawing a blank|i'?m (?:lost|stuck|confused)|this is (?:hard|confusing)|not (?:really )?sure(?:\s+yet)?)\b/i;

function isMultiSentenceDraft(text: string, words: number): boolean {
  if (words < 14) return false;
  const sentences = text
    .split(/[.!?]+/)
    .map((part) => part.trim())
    .filter((part) => part.split(/\s+/).length >= 4);
  return sentences.length >= 2;
}

/** Context, not a normal idea: a short confused note, or a question about what the material means. */
export function wantsMaterialContext(text: string): boolean {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (!t || RESEARCH.test(t)) return false;
  if (CONTEXT.test(t)) return true;
  const words = t.split(" ").filter(Boolean).length;
  return words <= 12 && /\b(?:confused|confusing|don'?t get it|do not get it)\b/i.test(t);
}
const INTERVIEW = /\b(?:interview me|ask me (?:some |a few )?questions|dig deeper|one (?:question )?at a time)\b/i;

export type ClassifyCtx = {
  /** The current step id or mode ("readback", "confirm", "interview", "story", ...). */
  step?: string | null;
  /** The typed route's mode, when the client already knows it. */
  mode?: string | null;
};

export function classifyTurn(text: string, ctx: ClassifyCtx = {}): { intent: TurnIntent; effort: Effort; search: boolean } {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  const words = t ? t.split(" ").length : 0;
  const pick = (intent: TurnIntent) => ({ intent, ...EFFORT_TABLE[intent] });
  const step = (ctx.step ?? "").toLowerCase();
  const mode = (ctx.mode ?? "").toLowerCase();
  if (step !== "continuous" && /^(?:readback|confirm|read_back)/.test(step)) return pick("readback");
  if (t && words <= 6 && ACK.test(t)) return pick("ack");
  if (isWriteRequest(t) || mode === "reframe") return pick("write_request");
  if (mode === "research" || RESEARCH.test(t)) return pick("research");
  if (mode === "summary" || SUMMARY.test(t) || wantsMaterialContext(t)) return pick("summary");
  if (mode === "interview" || INTERVIEW.test(t)) return pick("interview");
  if (mode === "story") return pick("story");
  if (mode === "lost" || (words <= 25 && LOST.test(t))) return pick("lost");
  if (mode === "answer" || (EXPLAIN.test(t) && /\?|^(?:explain|tell me)/i.test(t))) return pick("explain");
  if (mode === "vague") return pick("probe");
  if (words >= 40 || (step === "continuous" && isMultiSentenceDraft(t, words))) return pick("story");
  if (words <= 3) return pick("chat");
  return pick("probe");
}

/** Which typed mode this turn really is: the client's guess, upgraded by what they actually asked. */
export function resolveMode<M extends string>(mode: M, intent: TurnIntent): M | "reframe" | "research" | "summary" {
  if (intent === "write_request") return "reframe";
  if (mode === "interview" || mode === "story") return mode;
  if (intent === "research") return "research";
  if (intent === "summary") return "summary";
  return mode;
}

/** The realtime voice takes "high" | "none" only. */
export const voiceEffort = (e: Effort): "high" | "none" => (e === "high" ? "high" : "none");
