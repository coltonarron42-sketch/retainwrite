/**
 * Shapes a continuous-chat reply so the conversation keeps moving (P2 #440):
 * finished sections stay finished, one question closes each reply, the same
 * checklist is never repeated, Flow Check is offered when the parts are in.
 * Deterministic, no model calls. Never writes sentences for the student.
 * // SOP: coaching only, never generate submission text
 */
import { lastQuestionOf, normQ } from "@/lib/coach/continuous-turn";
import { sectionHasStudentText, sectionLabel } from "@/lib/papers/active-section";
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

function namedIn(text: string, secs: Sec[]): Sec | null {
  let best: { at: number; sec: Sec } | null = null;
  for (const a of ALIASES) {
    const at = text.search(a.msg);
    if (at < 0) continue;
    const sec = secs.filter((s) => a.title.test(s.title))[0];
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

const STOP = new Set("that this with from they their what have your will about just then than into more some like need still make makes want also been were when them there which would could should those these here only very much such even after before because".split(" "));
function contentWords(text: string): Set<string> {
  return new Set(
    normQ(text)
      .split(" ")
      .filter((w) => w.length >= 4 && !STOP.has(w)),
  );
}

function repeatsRecent(reply: string, recent: string[]): boolean {
  const a = contentWords(reply);
  if (a.size < 6) return false;
  return recent.some((r) => {
    const b = contentWords(r);
    if (b.size < 6) return false;
    let shared = 0;
    for (const w of a) if (b.has(w)) shared += 1;
    return shared >= 5 && shared / Math.min(a.size, b.size) >= 0.4;
  });
}

const CLOSERS = [
  (l: string) => `What's the next detail you want to add to the ${l}?`,
  (l: string) => `What is the strongest point you have so far for the ${l}?`,
  (l: string) => `Which part of the ${l} feels least clear to you right now?`,
];

function closingQuestion(label: string, recentPau: string[]): string {
  const seen = recentPau.slice(-4).map((t) => normQ(lastQuestionOf(t)));
  const opts = CLOSERS.map((f) => f(label));
  return opts.filter((q) => !seen.includes(normQ(q)))[0] ?? opts[recentPau.length % opts.length]!;
}

const MOVE_ON = [
  "I won't keep repeating that point. It's yours to use whenever you want.",
  "That note is already on the table, so let's leave it there.",
  "I've said enough about that part. Let's try a different angle.",
];

const hasQuestion = (paras: string[]) => paras.some((p) => p.includes("?"));
const mentions = (text: string, sec: Sec | null) => {
  if (!sec) return false;
  const alias = ALIASES.filter((a) => a.title.test(sec.title))[0];
  return alias ? alias.msg.test(text) : text.toLowerCase().includes(sectionLabel(sec.title));
};

/**
 * Pau never calls a section finished when it holds none of the student's writing (P3, QA after #448:
 * "The conclusion is finished" before the conclusion had any writing).
 */
function dropUntrueFinished(paras: string[], doc: SharedPaperDocument): string[] | null {
  const secs = ordered(doc);
  const text = paras.join(" ");
  for (const sec of secs) {
    if (sectionHasStudentText(sec)) continue;
    const alias = ALIASES.filter((a) => a.title.test(sec.title))[0];
    const name = alias ? alias.msg.source : sectionLabel(sec.title).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const said = new RegExp(`(?:${name})[^.?!]{0,30}\\b(?:is|are|'s)\\s+(?:done|finished|set|complete)\\b|\\b(?:done|finished)\\s+with\\s+(?:the\\s+|your\\s+)?(?:${name})`, "i");
    if (said.test(text)) {
      return [
        `The ${sectionLabel(sec.title)} has none of your writing yet.`,
        "What do you already know you want to say there?",
      ];
    }
  }
  return null;
}

function shapeContinuousReplyCore(input: {
  paras: string[];
  message: string;
  doc: SharedPaperDocument | null | undefined;
  turns: Turn[];
  sectionHint?: string | null;
}): string[] {
  const { paras, doc } = input;
  if (!paras.length || !doc || !doc.sections.length) return paras;
  const pr = progressOf({ doc, turns: input.turns, message: input.message, sectionHint: input.sectionHint });
  const recentPau = input.turns.filter((t) => t.who === "pau").map((t) => t.text);
  const text = paras.join(" ");
  const announced = announcedSectionFor(paras, doc);
  const studentFocus = focusSectionFor({ doc, turns: input.turns, message: input.message });
  const focus = announced ?? studentFocus ?? pr.justFinished ?? pr.current;
  const label = sectionLabel(focus?.title ?? "paper");
  const nextLabel = pr.next ? sectionLabel(pr.next.title) : null;
  const allDone = pr.finished.size >= pr.secs.length;
  const recentFlow = recentPau.slice(-6).some((t) => /flow check/i.test(t));

  if (allDone && pr.justFinished && !recentFlow && !/flow check/i.test(text)) {
    const empty = pr.secs.filter((x) => !sectionHasStudentText(x))[0];
    if (empty) {
      return [
        `The ${sectionLabel(empty.title)} has none of your writing yet.`,
        "What do you already know you want to say there?",
      ];
    }
    return [
      `Every part of your paper has your writing in it now.`,
      "Want to run a Flow Check on what you have, or keep going on something first?",
    ];
  }
  const upNext = studentFocus && studentFocus.id !== pr.justFinished?.id ? studentFocus : pr.next;
  if (pr.justFinished && upNext && !announced && !mentions(text, upNext)) {
    return [
      `Good, the ${sectionLabel(pr.justFinished.title)} is set.`,
      `Next up is the ${sectionLabel(upNext.title)}. What do you already know you want to say there?`,
    ];
  }
  const msg = normQ(input.message);
  if (msg.split(" ").length >= 6 && normQ(text).includes(msg) && normQ(text).length <= msg.length + 20) {
    return ["Got it.", closingQuestion(label, recentPau)];
  }
  if (repeatsRecent(text, recentPau.slice(-3))) {
    const used = recentPau.filter((t) => MOVE_ON.some((m) => t.startsWith(m))).length;
    const lead = MOVE_ON[used % MOVE_ON.length]!;
    const ask =
      pr.next && pr.next.id !== pr.current?.id
        ? `Want to keep going on the ${label}, or move to the ${nextLabel}?`
        : closingQuestion(label, recentPau);
    return [lead, ask];
  }
  if (!hasQuestion(paras)) return [...paras, closingQuestion(label, recentPau)];
  return paras;
}

const STATED_MOVE =
  /\b(?:next up|up next|next is|next we(?:'ll| will)|let'?s (?:move|turn|go|work|look|start)(?: on)?(?: to| on| at| with)?|moving (?:on )?to|now (?:let'?s )?(?:for|on|turn to)|on to|switch(?:ing)? to|shift to)\s+(?:is\s+)?(?:the\s+)?([^.?!\n]{0,60})/i;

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

/** The last real turns for Pau's prompt: up to 16, each up to 700 characters (#442 audit item b). */
export function recentConversationForPrompt(turns: { who: "student" | "pau"; text: string }[]): { who: "student" | "pau"; text: string }[] {
  return turns.slice(-16).map((t) => ({ who: t.who, text: t.text }));
}

export function shapeContinuousReply(input: Parameters<typeof shapeContinuousReplyCore>[0]): string[] {
  const shaped = shapeContinuousReplyCore(input);
  if (!input.doc || !input.doc.sections.length) return shaped;
  return dropUntrueFinished(inOrderAfterDone(shaped, input), input.doc) ?? inOrderAfterDone(shaped, input);
}

/**
 * "<Section> is done." moves to the next section in outline order, even when Pau named a later one
 * (QA after #449: "The introduction is done." jumped to the analysis, past the summary).
 */
function inOrderAfterDone(paras: string[], input: Parameters<typeof shapeContinuousReplyCore>[0]): string[] {
  const doc = input.doc;
  if (!doc) return paras;
  const secs = ordered(doc);
  const named = input.message.split(/(?<=[.!?])\s+/).filter((part) => DONE.test(part)).map((part) => namedIn(part, secs)).filter(Boolean) as Sec[];
  const done = named.at(-1);
  if (!done || STATED_MOVE.test(input.message)) return paras;
  let doneAt = -1;
  let announcedAt = -1;
  secs.forEach((s, i) => {
    if (s.id === done.id) doneAt = i;
  });
  const next = secs[doneAt + 1];
  if (!next) return paras;
  const announced = announcedSectionFor(paras, doc);
  if (announced) secs.forEach((s, i) => {
    if (s.id === announced.id) announcedAt = i;
  });
  if (!announced || announced.id === next.id || announcedAt < doneAt + 1) return paras;
  const idea = !sectionHasStudentText(next) && next.notes.some((n) => !n.addressed && n.text.trim().length > 0);
  return [
    `Good, the ${sectionLabel(done.title)} is set. Next up is the ${sectionLabel(next.title)}${idea ? ", which has an idea, no sentences yet" : ""}.`,
    idea
      ? `Your note there is a start. How would you say it in your own sentence?`
      : `What do you already know you want to say there?`,
  ];
}
