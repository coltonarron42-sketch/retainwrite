/**
 * Progress the app tracks and hands to Pau as context (P2 #440, North Star NS-24), plus the
 * checks that make her regenerate when a reply contradicts the Skeleton. No code here writes
 * her reply: nothing is replaced with fixed text.
 * // SOP: coaching only, never generate submission text
 */
import { lastQuestionOf } from "@/lib/coach/continuous-turn";
import { groundSkeletonClaims, missingEarlierLine } from "@/lib/coach/skeleton-claims";
import { sectionHasStudentText, sectionLabel } from "@/lib/papers/active-section";
import { splitSentences } from "@/lib/text/sentences";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

type Turn = { who: "student" | "pau"; text: string; sectionKey?: string | null };
type Sec = SharedPaperDocument["sections"][number];

const ALIASES: { msg: RegExp; title: RegExp }[] = [
  { msg: /\bintro\w*|\bopening\b/i, title: /^\W*(?:intro|opening)/i },
  { msg: /\bthesis\b/i, title: /^\W*thesis/i },
  { msg: /\bsummar\w*/i, title: /^\W*summar/i },
  { msg: /\banalys\w*|\bbody\b/i, title: /^\W*(?:analys|body)/i },
  { msg: /\bcounter\w*|\brebuttal\b/i, title: /^\W*(?:counter|rebuttal)/i },
  { msg: /\bconclu\w*/i, title: /^\W*conclu/i },
];

const DONE =
  /\b(?:is|are|'s)\s+(?:done|finished|set|complete)\b|\b(?:done|finished) with\b|\bmove on\b|\bnext section\b|what'?s next/i;

const ordered = (doc: SharedPaperDocument): Sec[] => doc.sections.slice().sort((a, b) => a.order - b.order);

function byKey(secs: Sec[], key: string | null | undefined): Sec | null {
  const k = (key ?? "").trim().toLowerCase();
  if (!k) return null;
  return secs.filter((s) => s.id.toLowerCase() === k || s.title.trim().toLowerCase() === k)[0] ?? null;
}

/** The same title test, but the word may sit anywhere in the title ("two or three body paragraphs"). */
const anywhere = (re: RegExp) => new RegExp(re.source.replace(/^\^\\W\*/, "\\b"), "i");

function namedIn(text: string, secs: Sec[]): Sec | null {
  let best: { at: number; sec: Sec } | null = null;
  for (const a of ALIASES) {
    const at = text.search(a.msg);
    if (at < 0) continue;
    const sec = secs.filter((s) => a.title.test(s.title))[0] ?? secs.filter((s) => anywhere(a.title).test(s.title))[0];
    if (sec && (!best || at < best.at)) best = { at, sec };
  }
  return best?.sec ?? null;
}

function progressOf(input: { doc: SharedPaperDocument; turns: Turn[]; message: string; sectionHint?: string | null }) {
  const secs = ordered(input.doc);
  const current = byKey(secs, input.sectionHint) ?? secs[0] ?? null;
  const finished = new Set<string>();
  const mark = (text: string, key: string | null | undefined) => {
    if (!DONE.test(text)) return null;
    const sec = namedIn(text, secs) ?? byKey(secs, key) ?? current;
    if (sec) finished.add(sec.id);
    return sec;
  };
  for (const t of input.turns) if (t.who === "student") mark(t.text, t.sectionKey);
  const justFinished = mark(input.message, input.sectionHint);
  const next = secs.filter((s) => !finished.has(s.id))[0] ?? null;
  return { secs, current, finished, justFinished, next };
}

const sentenceCountOf = (sec: Sec): number =>
  sec.sentences?.length ? sec.sentences.length : sec.prose?.trim() ? 1 : 0;

const stateOf = (sec: Sec): string =>
  sectionHasStudentText(sec)
    ? "has the student's sentences"
    : sec.notes.some((n) => !n.addressed && n.text.trim().length > 0)
      ? "has an idea, no sentences yet"
      : "empty";

/** The outline's sections with their real state, what the student said is done, and what comes next in order. */
export function progressForPau(input: {
  doc: SharedPaperDocument;
  turns: Turn[];
  message: string;
  sectionHint?: string | null;
}): {
  sections: { title: string; state: string; sentences: number }[];
  /** Sections the student said are done, in their own words. Saying so does not change what the Skeleton holds (P2 #456). */
  studentSaidDone: string[];
  studentJustSaidDone: string | null;
  /** What the Skeleton really holds in the section the student just called done (P3, QA n=240). */
  /** What the Skeleton really holds in the section the student just called done (P3, QA n=240). */
  studentJustSaidDoneState: string | null;
  nextInOutlineOrder: string | null;
  lastQuestionPauAsked: string | null;
} {
  const pr = progressOf(input);
  let at = -1;
  pr.secs.forEach((x, i) => {
    if (pr.justFinished && x.id === pr.justFinished.id) at = i;
  });
  const lastPau = input.turns.filter((t) => t.who === "pau").at(-1);
  return {
    // #488: how many sentences each section holds, so Pau can judge how far the draft has really come.
    sections: pr.secs.map((x) => ({ title: sectionLabel(x.title), state: stateOf(x), sentences: sentenceCountOf(x) })),
    studentSaidDone: pr.secs.filter((x) => pr.finished.has(x.id)).map((x) => sectionLabel(x.title)),
    studentJustSaidDone: pr.justFinished ? sectionLabel(pr.justFinished.title) : null,
    studentJustSaidDoneState: pr.justFinished ? stateOf(pr.justFinished) : null,
    nextInOutlineOrder: at >= 0 && pr.secs[at + 1] ? sectionLabel(pr.secs[at + 1]!.title) : null,
    lastQuestionPauAsked: (lastPau ? lastQuestionOf(lastPau.text) : "") || null,
  };
}

const SAID_FINISHED_TAIL = "\\b(?:is|are|'s)\\s+(?:done|finished|set|complete)\\b";
const escapeRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The pattern that catches Pau saying a section is finished, for one section. */
function finishedClaimFor(sec: Sec): RegExp {
  const alias = ALIASES.filter((a) => a.title.test(sec.title))[0];
  const name = alias ? alias.msg.source : escapeRe(sectionLabel(sec.title));
  return new RegExp(`(?:${name})[^.?!]{0,30}${SAID_FINISHED_TAIL}|\\b(?:done|finished)\\s+with\\s+(?:the\\s+|your\\s+)?(?:${name})`, "i");
}

/**
 * What counts as already said. When the student is pointing at an earlier line, their own pointer
 * (this message) is not evidence that the line exists, so only earlier turns count.
 */
function knownStudentTexts(input: { doc: SharedPaperDocument | null | undefined; message: string; priorStudentTexts: string[] }): string[] {
  const pointing = missingEarlierLine({ message: input.message, doc: input.doc, priorStudentTexts: input.priorStudentTexts }) !== null;
  return pointing ? input.priorStudentTexts : [...input.priorStudentTexts, input.message];
}

/**
 * When Pau's draft contradicts the page, this says why, so she can answer again with the facts
 * (NS-18, NS-19). It never replaces her words. Null when nothing conflicts.
 */
export function skeletonConflictNote(input: {
  paras: string[];
  doc: SharedPaperDocument | null | undefined;
  message: string;
  /** What the student said in earlier turns, not this message. */
  priorStudentTexts: string[];
}): string | null {
  const doc = input.doc;
  if (!doc || !doc.sections.length) return null;
  const text = input.paras.join(" ");
  const notes: string[] = [];
  for (const sec of ordered(doc)) {
    if (!sectionHasStudentText(sec) && finishedClaimFor(sec).test(text)) {
      notes.push(`Your draft called the ${sectionLabel(sec.title)} finished, but the Skeleton shows none of the student's sentences there (${stateOf(sec)}). Say what is actually on the page.`);
    }
  }
  const grounded = groundSkeletonClaims({ paras: input.paras, doc, studentTexts: knownStudentTexts(input) });
  if (grounded.join(" ") !== text.trim() && input.paras.length) {
    notes.push("Your draft pointed to something the student wrote earlier that is not in the Skeleton or the conversation. Only refer to what is really there.");
  }
  return notes.length ? notes.join(" ") : null;
}

/** What Pau is told before she answers when the student points at an earlier line that is not on the page. */
export function pageCheckFor(input: {
  message: string;
  doc: SharedPaperDocument | null | undefined;
  priorStudentTexts: string[];
}): string | null {
  const missing = missingEarlierLine({ message: input.message, doc: input.doc, priorStudentTexts: input.priorStudentTexts });
  if (!missing) return null;
  const topic = /about ([^.]+?) in your Skeleton/.exec(missing[0] ?? "")?.[1];
  return `The student points to an earlier line${topic ? ` about ${topic}` : ""}. No line in the Skeleton or the conversation holds it. Do not agree with it as if it exists.`;
}

/** Last resort after a regenerate still conflicts: drop only the false sentences and keep the rest of her words. */
export function withoutConflicts(input: {
  paras: string[];
  doc: SharedPaperDocument | null | undefined;
  message: string;
  priorStudentTexts: string[];
}): string[] {
  const doc = input.doc;
  if (!doc) return input.paras;
  const empties = ordered(doc).filter((x) => !sectionHasStudentText(x));
  const grounded = groundSkeletonClaims({ paras: input.paras, doc, studentTexts: knownStudentTexts(input) });
  const out: string[] = [];
  for (const para of grounded) {
    const kept = splitSentences(para).filter((sentence) => !empties.some((sec) => finishedClaimFor(sec).test(sentence)));
    if (kept.length) out.push(kept.join(" "));
  }
  return out;
}

const STATED_MOVE =
  /\b(?:next up|up next|next is|next we(?:'ll| will)|let'?s (?:move|turn|go|work|look|start)(?: on)?(?: to| on| at| with)?|moving (?:on )?to|now (?:let'?s )?(?:for|on|turn to)|on to|switch(?:ing)? to|shift to)\s*[:,\u2014-]?\s+(?:is\s+)?(?:the\s+)?([^.?!\n]{0,60})/i;

/**
 * The section this student line belongs to (P2 #442): the section the student names,
 * else the one Pau just said she was moving to. Null when neither applies, so the
 * model's target and the chat's current section keep working as before.
 */
export function focusSectionFor(input: {
  doc: SharedPaperDocument | null | undefined;
  turns: Turn[];
  message: string;
}): Sec | null {
  if (!input.doc) return null;
  const secs = ordered(input.doc);
  // The student's own stated move wins: "Next is the conclusion", "moving on to the thesis".
  const ownMove = STATED_MOVE.exec(input.message)?.[1];
  const moved = ownMove ? namedIn(ownMove, secs) : null;
  if (moved) return moved;
  // Otherwise the last section a sentence names without closing it ("Analysis is done. For my conclusion, ...").
  const parts = input.message.split(/(?<=[.!?])\s+/).filter(Boolean);
  let target: Sec | null = null;
  let closed = false;
  for (const part of parts) {
    const named = namedIn(part, secs);
    if (!named) continue;
    if (DONE.test(part)) {
      closed = true;
      continue;
    }
    target = named;
  }
  if (target) return target;
  if (closed) return null;
  const lastPau = input.turns.filter((t) => t.who === "pau").at(-1);
  const move = lastPau ? STATED_MOVE.exec(lastPau.text)?.[1] : null;
  return move ? namedIn(move, secs) : null;
}

/** The section after the one the student just closed ("The introduction is done."), for when Pau names none. */
export function sectionAfterClosed(input: { doc: SharedPaperDocument | null | undefined; message: string }): Sec | null {
  if (!input.doc) return null;
  const secs = ordered(input.doc);
  let closed: Sec | null = null;
  for (const part of input.message.split(/(?<=[.!?])\s+/).filter(Boolean)) {
    const named = namedIn(part, secs);
    if (named && DONE.test(part)) closed = named;
  }
  if (!closed) return null;
  const after = secs.filter((x) => x.order > closed!.order);
  return after.filter((x) => !sectionHasStudentText(x))[0] ?? null;
}

/** The section Pau's reply says she is moving to ("Next up is the analysis section"), else null. */
export function announcedSectionFor(paras: string[], doc: SharedPaperDocument | null | undefined): Sec | null {
  if (!doc) return null;
  const move = STATED_MOVE.exec(paras.join(" "))?.[1];
  return move ? namedIn(move, ordered(doc)) : null;
}

const FLOW_ASK =
  /\b(?:flow\s*checks?|run\s+flow\s*check|start\s+flow\s*check|ready\s+for\s+flow\s*check)\b/i;

/**
 * "Let's do Flow Check" always starts it (intake plan P6.1), whatever the model returned.
 * Names any section that has none of the student's writing so the check's gaps are no surprise.
 */
export function flowCheckAsk(input: {
  message: string;
  doc: SharedPaperDocument | null | undefined;
}): { ready: true; paras: string[] } | null {
  if (!FLOW_ASK.test(input.message)) return null;
  if (/\b(?:flow of|the flow)\b/i.test(input.message) && !/flow\s*check/i.test(input.message)) return null;
  const empty = input.doc ? ordered(input.doc).filter((s) => !sectionHasStudentText(s)) : [];
  if (!empty.length) return { ready: true, paras: ["Sounds good, opening Flow Check on what you have."] };
  const hasIdea = (s: Sec) => s.notes.some((n) => !n.addressed && n.text.trim().length > 0);
  const phrase = (xs: Sec[], tail: string) => {
    const list = xs.map((s) => `the ${sectionLabel(s.title)}`);
    const names = list.length === 1 ? list[0]! : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
    return `${names[0]!.toUpperCase()}${names.slice(1)} ${list.length === 1 ? "has" : "have"} ${tail}`;
  };
  const plain = empty.filter((s) => !hasIdea(s));
  const ideas = empty.filter(hasIdea);
  const said = [plain.length ? phrase(plain, "none of your writing yet") : "", ideas.length ? phrase(ideas, "an idea, no sentences yet") : ""]
    .filter(Boolean)
    .join(", and ");
  return {
    ready: true,
    paras: [`Opening Flow Check on what you have so far. ${said}, so it will show as empty.`],
  };
}

/** The last real turns for Pau's prompt: up to 16, prompt-capped only at read time. */
export function recentConversationForPrompt(turns: { who: "student" | "pau"; text: string }[]): { who: "student" | "pau"; text: string }[] {
  return turns.slice(-16).map((t) => ({
    who: t.who,
    text: t.text.length <= 6000 ? t.text : `${t.text.slice(0, 5999).replace(/\s+\S*$/, "")}…`,
  }));
}

/**
 * The section Pau is told the turn is about (P2 #456). The section the student names in this message
 * wins, including one they call done ("The introduction is done."), so she looks at that section's
 * real state even when the chat has already moved on. Otherwise the usual focus, else the chat's section.
 */
export function sectionInFocusFor(input: { doc: SharedPaperDocument | null | undefined; turns: Turn[]; message: string; sectionHint?: string | null }): Sec | null {
  if (!input.doc) return null;
  const secs = ordered(input.doc);
  const ownMove = STATED_MOVE.exec(input.message)?.[1];
  const moved = ownMove ? namedIn(ownMove, secs) : null;
  if (moved) return moved;
  let named: Sec | null = null;
  for (const part of input.message.split(/(?<=[.!?])\s+/).filter(Boolean)) {
    const hit = namedIn(part, secs);
    if (hit) named = hit;
  }
  if (named) return named;
  const focus = focusSectionFor({ doc: input.doc, turns: input.turns, message: input.message });
  if (focus) return focus;
  return byKey(secs, input.sectionHint);
}
