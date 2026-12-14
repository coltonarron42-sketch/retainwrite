/**
 * Shapes a continuous-chat reply so the conversation keeps moving (P2 #440):
 * finished sections stay finished, one question closes each reply, the same
 * checklist is never repeated, Flow Check is offered when the parts are in.
 * Deterministic, no model calls. Never writes sentences for the student.
 * // SOP: coaching only, never generate submission text
 */
import { lastQuestionOf, normQ } from "@/lib/coach/continuous-turn";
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

/** A short spoken name for a section ("summary paragraph"), cut before the rubric wording. */
function sectionLabel(title: string): string {
  const t = title.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  const cut = t.split(/\s+(?:leading|presenting|restating|supporting|tying|of|that|which|with|about)\b/i)[0] ?? t;
  return cut.trim().toLowerCase() || t;
}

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

export function shapeContinuousReply(input: {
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
  const label = sectionLabel((pr.justFinished ?? pr.current)?.title ?? "paper");
  const nextLabel = pr.next ? sectionLabel(pr.next.title) : null;
  const allDone = pr.finished.size >= pr.secs.length;
  const stalled = pr.finished.size >= 3 && input.turns.length >= 20;
  const recentFlow = recentPau.slice(-6).some((t) => /flow check/i.test(t));

  if ((allDone || stalled) && !recentFlow && !/flow check/i.test(text)) {
    return [
      `You've got ${pr.finished.size} of ${pr.secs.length} parts done.`,
      `Want to run a Flow Check on what you have, or keep going on the ${nextLabel ?? label}?`,
    ];
  }
  if (pr.justFinished && pr.next && !mentions(text, pr.next)) {
    return [`Good, the ${label} is set.`, `Next up is the ${nextLabel}. What do you already know you want to say there?`];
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
  const named = namedIn(input.message, secs);
  if (named) return named;
  const lastPau = input.turns.filter((t) => t.who === "pau").at(-1);
  const move = lastPau ? STATED_MOVE.exec(lastPau.text)?.[1] : null;
  return move ? namedIn(move, secs) : null;
}
