/**
 * Pau answering content/teaching questions in typed Stages 1-3 (QA 11/23):
 * the shared prompt and output cleanup. Coaching only: never their sentences.
 * // SOP: coaching only, never generate submission text
 */
import { dropBarePraise, stripHollowPraise, stripReadingRefusal } from "@/lib/stage1/paper-context";

import { pauTextSystem, type PauTextMode } from "@/lib/coach/pau-prompt";

/** PC-31: the typed modes Pau answers in (Colton t207u prompt). */
export type CoachAnswerMode = PauTextMode;

/** PC-31: the system prompt for one typed turn (Colton's Role/Objective/Flow/Guardrails/Voice + house rules + this mode). */
export function coachAnswerSystem(mode: CoachAnswerMode, o: { plain?: boolean } = {}): string {
  return `${pauTextSystem(mode, o)}\n${COACH_ANSWER_RULES}`;
}

/** The words they turn in are theirs. A labeled example of how a line can work is not their submission. */
export const COACH_ANSWER_RULES = `The words they submit are theirs. A labeled example of how a sentence like that can work is fine. Writing their paragraph is not.`;

/** The "answer" mode prompt (kept as a constant for callers and tests). */
export const COACH_ANSWER_SYSTEM = coachAnswerSystem("answer");

/**
 * PC-31: clean a typed Pau reply. Bullets stay their own items ("• "), up to 8
 * items (2-4 research options or 3-5 summary bullets plus a lead and the ask).
 */
export function cleanPauParas(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw.map((p) => String(p ?? "")) : typeof raw === "string" ? raw.split(/\n+/) : [];
  return list
    .flatMap((p) => p.split(/\n+/))
    .map((p, i) => (i === 0 ? stripHollowPraise(dropBarePraise(p)) : p))
    .map((p) =>
      stripReadingRefusal(
        p
          .replace(/^\s*(?:[-*–]|\d{1,2}[.)])\s+/, "• ")
          .replace(/[*#_`]+/g, "")
          .replace(/\s+/g, " ")
          .trim(),
      ),
    )
    .map(joinSpacedDomains)
    .map(dropInventedClaims)
    .filter((p) => p.length > 0 && p.length <= 900 && p !== "•")
    .slice(0, 8);
}

/** "sagepub. com" / "hbr . org's" → "sagepub.com" / "hbr.org's" (a site name the model spaced out to avoid a link). */
export function joinSpacedDomains(p: string): string {
  return p.replace(/\b([A-Za-z0-9-]{2,})[\s\u00a0\u200b]*\.[\s\u00a0\u200b]+(com|org|edu|net|gov|io|co|uk|ca|au)\b/g, "$1.$2");
}

export function cleanCoachAnswer(raw: unknown, ctx?: { mode?: CoachAnswerMode; message?: string }): string[] {
  if (!Array.isArray(raw)) return [];
  // QA 7:11 AM: praise has to name something specific, so a bare leading "Nice." / "That tracks." always goes.
  void ctx;
  return raw
    .map((p, i) => (i === 0 ? stripHollowPraise(dropBarePraise(String(p ?? ""))) : String(p ?? "")))
    .map((p) => stripReadingRefusal(String(p ?? "").replace(/[*#_`]+/g, "").replace(/\s+/g, " ").trim()))
    .map(dropInventedClaims)
    .filter((p) => p.length > 0 && p.length <= 900)
    .slice(0, 3);
}

/**
 * A vague note: hedged, generic, and short, with nothing specific in it
 * ("a good leader should be nice to people i guess"). Pushed once per section.
 */
export function isVagueNote(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  const words = t.split(" ").filter(Boolean);
  if (words.length >= 25) return false;
  const hedge = /\b(i guess|i think|maybe|idk|i don'?t know|kind of|kinda|sort of|stuff|things|whatever|probably|something like)\b/i.test(t);
  const specific = /\b[A-Z][a-z]{2,}\b/.test(t.replace(/^\S+/, "")) || /\d/.test(t) || /["“]/.test(t) || /\b(because|since|for example|like when|such as)\b/i.test(t);
  if (specific) return false;
  return hedge || words.length < 8;
}

/** A content/teaching question to the coach, not their idea (rules fast path). */
const CONTENT_Q =
  /(^|[.!?]\s+)(what|who|which|how|why)\b[^.!?]{3,}\?|\b(examples? of|give me (an |some )?examples?|show me (an |some )?examples?|an example (outline )?(line|sentence)|what does a good|what makes a good|tell me about|explain (what|how|the|to me))\b/i;

export function isContentQuestion(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t || t.split(" ").length > 30) return false;
  // Their own claim phrased with a question mark ("maybe leaders should listen?") stays content.
  if (/\b(i think|i believe|my point|my idea|i'?d argue)\b/i.test(t)) return false;
  return CONTENT_Q.test(t);
}

/* ---------------- QA 5:51 PM: one ask, labelled background, no invented reading links ---------------- */

export const BACKGROUND_LABEL = "From general background (check before citing):";

/** Abbreviations that never end a sentence ("task vs. relationship", "e.g.", "Ch. 4"). */
const ABBREV = /\b(vs|e\.g|i\.e|etc|Dr|Mr|Mrs|Ms|Ch|ch|No|St|Inc|Co|Jr|Sr|U\.S|approx)\.(?=\s)/g;
const sentencesOf = (t: string) =>
  (t.replace(/\s+/g, " ").trim().replace(ABBREV, "$1\u0000").match(/[^.!?]+(?:[.!?]+["”’)]*|$)/g) ?? [])
    .map((x) => x.replace(/\u0000/g, ".").trim())
    .filter(Boolean);
const isQuestion = (s: string) => /\?["”’)]*$/.test(s.trim());

/**
 * Exactly ONE question per reply (R1): only the last question sentence survives, and a stacked
 * ask inside it ("Which change episode…, and which counterargument…?") keeps its first ask.
 */
export function oneQuestion(paras: string[]): string[] {
  const all = paras.map((p) => sentencesOf(p));
  let lastP = -1;
  let lastS = -1;
  all.forEach((ss, i) => ss.forEach((x, j) => { if (isQuestion(x)) { lastP = i; lastS = j; } }));
  return all
    .map((ss, i) =>
      ss
        .filter((x, j) => !isQuestion(x) || (i === lastP && j === lastS))
        .map((x) => (isQuestion(x) ? splitStackedAsk(x) : x))
        .join(" ")
        .trim(),
    )
    .filter(Boolean);
}

function splitStackedAsk(q: string): string {
  const m = q.match(/^(.{12,}?)(?:[,;:]\s*|\s+)(?:and|or|plus|also)\s+(?:which|what|how|why|who|where|when|do|does|did|is|are|would|could|can|should|will)\b.+\?$/i);
  return m ? `${m[1]!.replace(/[\s,;:]+$/, "")}?` : q;
}

const ATTRIB = /\b(describe[sd]?|say[s]?|said|argue[sd]?|note[sd]?|add[s]?|added|stress(?:es|ed)?|define[sd]?|write[s]?|wrote|explain[sd]?|cover[s]?|survey[s]?|treat[s]?|link[s]?|suggest[s]?|calls?|emphasi[sz]e[sd]?|point[s]? out|highlight[s]?|frame[sd]?|discuss(?:es|ed)?)\b/i;

/** A sentence that points back at the leader without naming them ("he", "his", "these habits"). */
const LEADER_REF = /\b(he|she|him|his|her|hers|these (?:habits|actions|moves|steps|practices|choices|behaviors|behaviours|traits|examples)|those (?:habits|actions|moves|steps|practices|choices|behaviors|behaviours|traits|examples)|this (?:habit|approach|example|behavior|behaviour))\b/i;

/** Author-like names the paper's reading list mentions (capitalized words in the context block). */
function readingNames(block: string, leader: string | null): string[] {
  const leaderParts = new Set((leader ?? "").toLowerCase().split(/\s+/).filter(Boolean));
  const skip = new Set("The A An Chapter Leadership Theory Practice Harvard Business Review HBR APA What Makes Leader Stage Body Introduction Conclusion Prof Professor Dr Due Using Write Graded Assignment Key Sources Readings Where Their They How Anything".split(" "));
  const out = new Set<string>();
  for (const line of block.split("\n").filter((l) => !/their words|in their words/i.test(l))) {
    for (const m of line.matchAll(/\b([A-Z][a-z]{2,}(?:-[A-Z][a-z]+)?)\b/g)) {
      const w = m[1]!;
      if (!skip.has(w) && !leaderParts.has(w.toLowerCase())) out.add(w);
    }
  }
  return [...out];
}

/**
 * Shape a content answer into (a) the readings part, (b) a labelled background part, then one
 * question. Post-checks (QA 5:51 PM): a sentence crediting a reading's author is kept only when
 * the reading's actual text (key points) is in the context; one that ties the student's leader to
 * an author is dropped unless that reading text names the leader. Leader facts left in paras move
 * to the labelled background part.
 */
export function shapeContentAnswer(input: { paras: string[]; background?: unknown; block: string; leader: string | null; message?: string }): string[] {
  const { block, leader } = input;
  const readingText = block
    .split("\n")
    .filter((l) => /your teaching content|^- Sources for that/i.test(l))
    .join("\n");
  const surname = leader ? leader.trim().split(/\s+/).pop()!.toLowerCase() : null;
  const namesLeader = (t: string) => Boolean(surname && new RegExp(`\\b${surname.replace(/[^a-z]/g, "")}\\b`, "i").test(t));
  const authors = readingNames(block, leader);
  const credits = (t: string) =>
    authors.filter((a) => new RegExp(`\\b${a}(?:'s|’s)?\\b`).test(t) && (ATTRIB.test(t) || new RegExp(`according to ${a}|${a}(?:'s|’s)\\b`).test(t)));
  const leaderInReadings = Boolean(surname && namesLeader(readingText));
  const background: string[] = Array.isArray(input.background) ? input.background.map((x) => String(x ?? "").replace(/\s+/g, " ").trim()).filter(Boolean) : [];
  // A question about their leader: everything that isn't a grounded reading sentence or the ask is
  // general background ("He also introduced profit-sharing…" never sits above the label unlabelled).
  const aboutLeader = namesLeader(input.message ?? "") || background.length > 0 || input.paras.some((p) => namesLeader(p));
  const kept: string[] = [];
  for (const p of input.paras) {
    const out: string[] = [];
    for (const x of sentencesOf(p)) {
      const by = credits(x);
      if (by.length) {
        // Not grounded in the reading's text, or ties their leader to an author who never discusses them.
        if (by.some((a) => !new RegExp(`\\b${a}\\b`).test(readingText))) continue;
        if (namesLeader(x) && !leaderInReadings) continue;
        // "These habits fit … Northouse … Goleman": the leader tied to the readings by reference.
        if (aboutLeader && !leaderInReadings && LEADER_REF.test(x)) continue;
        // "…Northouse covers in Chapter 4": a chapter's contents only when that chapter's text is in the context.
        if (/\bchapter\s+\d+/i.test(x) && !/\bchapter\s+\d+/i.test(readingText)) continue;
        out.push(x);
        continue;
      }
      if (!isQuestion(x) && ((aboutLeader && !/^(?:in|from) (?:the )?readings?\b/i.test(x)) || (namesLeader(x) && !leaderInReadings))) {
        background.push(x);
        continue;
      }
      out.push(x);
    }
    if (out.length) kept.push(out.join(" "));
  }
  const asked = background.filter(isQuestion);
  const bg = background
    .map((x) => x.replace(/^(?:also,?\s+)/i, ""))
    .map((x) => x.replace(/^from general background[^:]*:\s*/i, "").replace(/^from general background,?\s*/i, ""))
    .map((x) => x.charAt(0).toUpperCase() + x.slice(1))
    .filter((x) => !isQuestion(x));
  // A question the model wrote can stay. Do not invent one.
  const result = [...kept];
  if (bg.length) result.push(`${BACKGROUND_LABEL} ${bg.join(" ")}`);
  result.push(...asked);
  return result.slice(0, 6);
}

/* ---------------- QA 6:15 PM: structured content answers ---------------- */

/** The answer-mode format: readings, general-background facts and the one question come back apart. */
export const COACH_ANSWER_STRUCTURED = `Mode "answer" output (QA 6:15 PM). Return JSON {"explain": string, "readingPoints": [{"text": string, "readingId": string}], "leaderFacts": [string], "question": string}.
- readingPoints: what the student's assigned readings say that answers the question. ONLY readings listed in "readings" (use its id), and ONLY what that reading's key_points support. Never credit a reading with a claim it doesn't make; never tie the student's leader to a reading or author unless that reading's key_points name the leader. The assigned readings are READINGS, never background: anything you say about them goes here, never in leaderFacts. Empty when no reading is relevant (for a question about how their own leader acted, usually empty). Plain sentences without "From your…" (the app adds the reading's name).
- leaderFacts: ONLY when the question is about a person (usually their leader) or asks for real examples; for a concept question ("What are the main leadership styles?") leave it EMPTY and use readingPoints and explain. General-background facts about real people, companies or events (for a question about a leader: 2-3 concrete things that person actually did: actions, decisions, habits, with names and specifics). Pick the 2-3 best-known, widely documented behaviors that show the student's style (student_style; e.g. for servant leadership: listening to associates, regular store visits, profit sharing), not side trivia or cost-cutting unless they asked about it. Leave out precise numbers, dates, distances and anecdotes unless they're famous; anything you're not sure is widely reported, leave out. Each item one or two complete, plain, grammatical sentences, standing alone. Never mention a reading or its author here, never connect the leader to a reading, never invent events, numbers or quotes; if you're not sure of a detail, leave it out. No label (the app adds "From general background (check before citing):").
- explain: 0-2 plain sentences of how-to or concept explanation in your own words (how a good intro works, what a term means). No facts about real people or events here and no claims about the readings; empty string when not needed.
- question: what you ask the student, if anything. Your judgment.
- Never state their thesis for them ("Your paper will argue…"); say "You picked…" instead.`;

export type ReadingRef = { id: string; title: string; author: string | null; noun: "article" | "chapter" | "book" | "reading"; points: string };

const NAME_SKIP = new Set("The A An Chapter Ch Leadership Theory Practice Harvard Business Review HBR What Makes Leader Key Points Book Article Reading Using Use".split(" "));

function authorOf(title: string): string | null {
  const t = title.replace(/[“”"']/g, (m) => (m === "'" ? "'" : ""));
  const by = t.match(/\bby\s+(?:[A-Z][a-z.]+\s+){0,2}([A-Z][a-z]+(?:-[A-Z][a-z]+)?)\b/);
  if (by) return by[1]!;
  const poss = t.match(/\b([A-Z][a-z]+(?:-[A-Z][a-z]+)?)['’]s\b/);
  if (poss && !NAME_SKIP.has(poss[1]!)) return poss[1]!;
  const of = t.match(/\bof\s+([A-Z][a-z]+)\b(?!\s*:)/);
  if (of && !NAME_SKIP.has(of[1]!)) return of[1]!;
  for (const m of t.matchAll(/\b([A-Z][a-z]{2,})\b/g)) if (!NAME_SKIP.has(m[1]!)) return m[1]!;
  return null;
}

const looksLikeReading = (x: string) => /\b(chapter|ch\.|article|book|reading|hbr|review|journal|by [A-Z])/i.test(x);

/** The paper's readings (assigned on the sheet, summarized, uploaded or still missing), each with an id. */
export function readingCatalog(ctx: {
  summaries?: { kind?: string; title?: string; points?: string[] }[];
  readings?: { title: string; text: string }[];
  missing?: string[];
  readback?: { mustInclude?: string[] } | null;
} | null): ReadingRef[] {
  if (!ctx) return [];
  const raw: { title: string; points: string }[] = [];
  for (const s of ctx.summaries ?? []) if (s && s.kind !== "assignment" && s.kind !== "overview" && s.kind !== "general" && s.title) raw.push({ title: s.title, points: (s.points ?? []).join(" ") });
  for (const r of ctx.readings ?? []) if (r?.title) raw.push({ title: r.title, points: String(r.text ?? "").slice(0, 600) });
  for (const m of ctx.missing ?? []) if (m) raw.push({ title: m, points: "" });
  for (const m of ctx.readback?.mustInclude ?? []) if (m && looksLikeReading(m)) raw.push({ title: m, points: "" });
  const groups: { titles: string[]; author: string | null; points: string[] }[] = [];
  for (const r of raw) {
    // QA 6:44 PM: a title with no name ("“What Makes a Leader?”") takes the author its key points name.
    const a = authorOf(r.title) ?? authorFromPoints(r.points);
    const core = coreTitle(r.title);
    const g = groups.find(
      (x) =>
        (a && x.author === a) ||
        x.titles.some((t) => {
          const c = coreTitle(t);
          return c === core || (c.length >= 8 && core.length >= 8 && (c.includes(core) || core.includes(c)));
        }),
    );
    if (g) {
      g.titles.push(r.title);
      if (r.points) g.points.push(r.points);
      g.author ??= a;
    } else groups.push({ titles: [r.title], author: a, points: r.points ? [r.points] : [] });
  }
  return groups.slice(0, 6).map((g, i) => {
    const all = g.titles.join(" ");
    const noun: ReadingRef["noun"] = /\b(hbr|article|review|journal)\b|[“"'‘]/i.test(all) && !/\bchapter|ch\./i.test(all) ? "article" : /\bchapter|ch\./i.test(all) ? "chapter" : /\bbook\b/i.test(all) ? "book" : "reading";
    return { id: `r${i + 1}`, title: g.titles.sort((a, b) => a.length - b.length)[0]!, author: g.author, noun, points: g.points.join(" ").slice(0, 900) };
  });
}

/** How a reading is introduced: "From your Goleman article:", "From your Northouse chapter:". */
export function readingLead(r: ReadingRef): string {
  if (r.author) return `From your ${r.author} ${r.noun}:`;
  // QA 6:44 PM: never doubled quotes ('From your reading "“What Makes a Leader?”"').
  const t = dequote(r.title);
  return t ? `From your reading, ${t}:` : "From your reading:";
}

/** A title without any quote marks around or inside it. */
export function dequote(t: string): string {
  return String(t ?? "").replace(/[“”"‘’]|(^|\s)'|'(\s|$)/g, "$1$2").replace(/\s+/g, " ").trim();
}

/** The work's own title, for matching "HBR article 'What Makes a Leader?' by Daniel Goleman" to "“What Makes a Leader?”". */
function coreTitle(t: string): string {
  return dequote(t)
    .replace(/\bby\s+(?:[A-Z][a-z.]+\s*){1,3}$/, "")
    .replace(/^[A-Z][a-z]+['’]s\s+/, "")
    .replace(/\b(?:the )?(?:hbr|harvard business review) article\b/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** "Goleman argues…" in a reading's key points names its author. */
function authorFromPoints(points: string): string | null {
  const m = points.match(/\b([A-Z][a-z]{2,}(?:-[A-Z][a-z]+)?)\s+(?:argues|says|names|writes|describes|treats|explains|claims|defines|lists|shows|surveys|notes)\b/);
  return m && !NAME_SKIP.has(m[1]!) && !/^(He|She|They|It|This|The|Each|Leaders?)$/.test(m[1]!) ? m[1]! : null;
}

/** "Your paper will argue…": stating their thesis for them (never; it's their pick). */
export const THESIS_FOR_THEM =
  /\b(?:your (?:paper|essay|thesis|argument|intro(?:duction)?|conclusion) (?:will|would|is going to|should|could|can|needs to|must) (?:argue|claim|show|prove|say|state|be that)|you(?:'ll|’ll| will| are going to|'re going to|’re going to) (?:argue|claim|prove)\b|your thesis is\b|your (?:main )?argument is that)/i;

/**
 * #480: a quoted sentence in Pau's reply that the student could paste into their paper as a claim: it reads as a
 * statement (not a question), is long enough to be a claim, is about their topic, and is not their own words read back.
 * A generic illustration of a technique about something else shares nothing with their topic and stays fine.
 */
const QUOTED_SENTENCE = /(?:^|[\s(:\u2014-])["\u201c'\u2018](.+?)(?:[.!?]["\u201d'\u2019]|["\u201d'\u2019][.!?])(?=\s|$)/g;
const topicWords = (t: string) => new Set((t.toLowerCase().match(/[a-z][a-z\u2019'-]{3,}/g) ?? []).map((w) => w.replace(/['\u2019]s$/, "").replace(/(?:es|s)$/, "")));
const flat = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function offeredPasteReadyClaim(reply: string, o: { studentTexts: string[]; topicText: string }): boolean {
  const topic = topicWords(`${o.topicText} ${o.studentTexts.join(" ")}`);
  if (!topic.size) return false;
  const theirs = o.studentTexts.map(flat).filter(Boolean);
  for (const m of reply.matchAll(QUOTED_SENTENCE)) {
    const quoted = (m[1] ?? "").trim();
    if (quoted.split(/\s+/).filter(Boolean).length < 5) continue;
    const q = flat(quoted);
    if (theirs.some((t) => t.includes(q) || q.includes(t))) continue;
    if ([...topicWords(quoted)].some((w) => topic.has(w))) return true;
  }
  return false;
}

/** A note spoken as if the student already wrote it. */
const STUDENT_VOICE =
  /\b(?:you(?:['’]ve| have) already (?:noted|said|written|mentioned)|you(?:['’]ve| have) noted|you noted\b|your note\b|you wrote\b|you(?:['’]ve| have) written)\b/i;

/** Handing over a finished claim, including "want to lock the idea that…". */
const CLAIM_HANDOFF =
  /\b(?:want to lock|let(?:['’]s| us) lock|lock (?:in )?(?:the |this |that )?idea|here(?:['’]s| is) (?:a |the |your )?(?:claim|sentence|line)|the idea that)\b/i;

const STAGE_LABEL = /\bstage\s*[1-4]\b/i;
const AS_THE_STUDENT = /^(?:i think|i believe|i(?:['’])d argue|my (?:point|claim|note) is)\b/i;
const LABELED_EXAMPLE = /\b(?:for example|a sentence like|how (?:a|that) (?:line|sentence) can work|labeled example)\b/i;
const TEACHING_FRAME = /\b(?:this (?:part|section)|a claim\b|can show|could be about|one of these|in your own words|which of those|what(?:['’]s| is) your idea)\b/i;
const RESULT_VERB = /\b(?:turned|created|proved|caused|became|expanded|established)\b/i;

/** True when a sentence invents the student's note or hands them a claim they could submit. */
export function inventedForStudent(sentence: string): boolean {
  const s = sentence.replace(/\s+/g, " ").trim();
  if (!s) return false;
  if (STUDENT_VOICE.test(s) || CLAIM_HANDOFF.test(s) || STAGE_LABEL.test(s) || AS_THE_STUDENT.test(s) || THESIS_FOR_THEM.test(s)) return true;
  if (isQuestion(s) || /^\s*•/.test(s) || LABELED_EXAMPLE.test(s) || TEACHING_FRAME.test(s)) return false;
  return s.split(/\s+/).filter(Boolean).length >= 8 && RESULT_VERB.test(s);
}

/** Drop invented notes and finished claims. A labeled example and a real question stay. */
export function dropInventedClaims(text: string): string {
  // Keep "hbr.org" intact. The sentence split treats every period as a stop.
  const masked = text.replace(/\b([A-Za-z0-9-]{2,})\.(com|org|edu|net|gov|io|co|uk|ca|au)\b/gi, "$1\u0001$2");
  return sentencesOf(masked)
    .filter((s) => !inventedForStudent(s.replace(/\u0001/g, ".")))
    .join(" ")
    .replace(/\u0001/g, ".")
    .trim();
}

/** A coach reply that invented their note or a claim becomes the fallback (teach, then ask). */
export function guardOwnedReply(paras: string[], fallback: string[]): string[] {
  const kept = paras.map((p) => dropInventedClaims(p)).filter((p) => p.length > 0);
  return kept.length ? kept : fallback.filter((p) => p.length > 0);
}

const DEFINITION = /\b(?:leadership|leaders?|approach|style)\b[^.]{0,40}\b(?:means|is about|is when|refers to|focuses on|is a|is an|puts|is defined)\b/i;

function cleanItem(x: unknown): string {
  return String(x ?? "")
    .replace(/[*#_`]+/g, "")
    .replace(/\s+/g, " ")
    .replace(/^(?:from general background[^:]*:\s*|from general background,?\s*|also,?\s+|and\s+)/i, "")
    .trim();
}

const capFirst = (x: string) => (x ? x.charAt(0).toUpperCase() + x.slice(1) : x);
const endStop = (x: string) => (/[.!?]["”’)]*$/.test(x) ? x : `${x}.`);

/**
 * One fact, checked on its own (QA 6:15 PM): a clause that names a reading's author (or "the
 * reading/chapter/article") is cut; the fact is dropped only when nothing concrete is left.
 */
export function cleanLeaderFact(fact: string, authors: string[]): string | null {
  const x0 = cleanItem(fact);
  if (!x0) return null;
  const keep: string[] = [];
  for (const sent of sentencesOf(x0)) {
    if (isQuestion(sent) || THESIS_FOR_THEM.test(sent)) continue;
    const mentions = (c: string) =>
      authors.some((a) => new RegExp(`\\b${a}(?:'s|’s)?\\b`).test(c)) || /\b(?:the|your|this|that) (?:readings?|chapter|article|book|text)\b|\bchapter \d+/i.test(c);
    if (!mentions(sent)) {
      keep.push(sent);
      continue;
    }
    // Cut the author's clause: keep what comes before it ("…first, and Northouse lists…"), or, when the
    // author leads ("As Goleman says, Walton…"), what comes after it.
    const body = sent.replace(/[.!?]+["”’)]*$/, "");
    const hit = body.search(new RegExp(`\\b(?:${[...authors, "(?:the|your|this|that) (?:readings?|chapter|article|book|text)", "chapter \\d+"].join("|")})`, "i"));
    const BOUND = /,\s*|;\s*|\s[—–-]\s|\s(?=(?:and|which|as|so|while|just as|in line with|consistent with|matching|fitting|echoing|reflecting|like)\s)/gi;
    const bounds = [...body.matchAll(BOUND)].map((m) => ({ at: m.index!, end: m.index! + m[0].length }));
    const before = bounds.filter((x) => x.at < hit).pop();
    const after = bounds.find((x) => x.at > hit);
    const tidy = (c: string) => {
      let y = c.trim();
      for (let i = 0; i < 4; i++) y = y.replace(/[\s,;—–-]+$/, "").replace(/\s+\b(?:and|which|as|so|while|just|like|in line with|consistent with)$/i, "").trim();
      return y.replace(/^(?:and|which|as|so|while|just as|like)\s+/i, "");
    };
    let joined = "";
    if (hit > 0 && before) joined = tidy(body.slice(0, before.at));
    else if (after) joined = tidy(body.slice(after.end));
    if (joined && mentions(joined)) joined = "";
    if (joined.split(/\s+/).length >= 5) keep.push(endStop(capFirst(joined)));
  }
  const out = keep.join(" ").trim();
  return out.split(/\s+/).length >= 5 ? out : null;
}

export type StructuredAnswer = { explain?: unknown; readingPoints?: unknown; leaderFacts?: unknown; question?: unknown };

export type ShapedAnswer = { paras: string[]; leaderFacts: number; readingPoints: number; aboutLeader: boolean };

/** "Who are some examples…", "give me examples of servant leaders", "which real leaders…". */
export function asksForExamples(message: string): boolean {
  return /\b(examples?|for instance|real[- ](?:life |world )?(?:leaders?|people|persons?|companies)|famous|well[- ]known|who (?:is|are|was|were|has|have)\b|which (?:leaders?|people|ceos?|companies)|name (?:a|some|a few) (?:leaders?|people|ceos?))/i.test(message);
}

/** Is the question about this person (their leader, or a person they name)? */
export function asksAboutLeader(message: string, leader: string | null): boolean {
  if (!leader) return false;
  const parts = leader.trim().split(/\s+/).filter((w) => w.length > 2);
  return parts.some((w) => new RegExp(`\\b${w.replace(/[^A-Za-z-]/g, "")}\\b`, "i").test(message));
}

/**
 * Render a structured answer: readings (each led by its name, unlabelled), then the labelled
 * general-background facts, then exactly one fitting question. Validated per item.
 */
export function shapeStructuredAnswer(input: { raw: StructuredAnswer; readings: ReadingRef[]; leader: string | null; message: string }): ShapedAnswer {
  const { raw, readings, leader, message } = input;
  const aboutLeader = asksAboutLeader(message, leader);
  const authors = readings.map((r) => r.author).filter((a): a is string => Boolean(a));
  const leaderParts = (leader ?? "").split(/\s+/).filter((w) => w.length > 2);
  const namesLeader = (t: string) => leaderParts.some((w) => new RegExp(`\\b${w.replace(/[^A-Za-z-]/g, "")}\\b`, "i").test(t));
  const byId = new Map(readings.map((r) => [r.id, r]));
  const readingOut = new Map<string, string[]>();
  const addReading = (r: ReadingRef, text: string) => {
    const t = cleanItem(text).replace(/^from (?:your|the) [^:]{2,80}:\s*/i, "");
    const sents = sentencesOf(t).filter((x) => !isQuestion(x) && !THESIS_FOR_THEM.test(x));
    // Never the leader tied to a reading that doesn't discuss them; chapter contents only with chapter text.
    const ok = sents.filter((x) => !(leader && namesLeader(x) && !namesLeader(r.points)) && !(/\bchapter\s+\d+/i.test(x) && !/\bchapter\s+\d+/i.test(r.points)));
    // Short and not repeated: at most two sentences per reading, near-duplicates dropped.
    const list = readingOut.get(r.id) ?? [];
    for (const x of ok) {
      if (x.split(/\s+/).length < 4 || list.length >= 2) continue;
      if (list.some((y) => overlap(y, x) >= 0.5)) continue;
      list.push(capFirst(endStop(x)));
    }
    if (list.length) readingOut.set(r.id, list);
  };
  for (const it of Array.isArray(raw.readingPoints) ? raw.readingPoints : []) {
    const r = byId.get(String((it as { readingId?: unknown })?.readingId ?? ""));
    if (!r) continue;
    addReading(r, String((it as { text?: unknown })?.text ?? ""));
  }
  // A claim crediting an assigned reading's author (outside a leader question) is a READING point, never background.
  // QA 6:15 walk: "Goleman focuses on…" / "Goleman names five…" is a reading claim too, whatever the verb.
  const creditTo = (x: string) => readings.find((r) => r.author && new RegExp(`\\b${r.author}(?:'s|’s)?\\b`).test(x));
  const facts: string[] = [];
  // QA 6:44 PM: a concept question ("What are the main leadership styles?") stays with the readings
  // and explain; leader facts only when the question is about the leader or asks for examples.
  const wantsFacts = aboutLeader || asksForExamples(message);
  for (const f of Array.isArray(raw.leaderFacts) ? raw.leaderFacts : []) {
    const x = cleanItem(f);
    const r = !aboutLeader && !namesLeader(x) ? creditTo(x) : undefined;
    if (r) {
      addReading(r, x);
      continue;
    }
    if (!wantsFacts) continue;
    const c = cleanLeaderFact(x, authors);
    if (c && !facts.includes(c)) facts.push(c);
  }
  // explain: how-to/concept only; a reading claim moves to its reading, a leader fact to background.
  const explain: string[] = [];
  for (const sent of sentencesOf(cleanItem(raw.explain))) {
    if (isQuestion(sent) || THESIS_FOR_THEM.test(sent)) continue;
    const r = creditTo(sent);
    if (r) {
      if (!(aboutLeader || namesLeader(sent))) addReading(r, sent);
      continue;
    }
    if (leader && namesLeader(sent)) {
      if (!wantsFacts) continue;
      const c = cleanLeaderFact(sent, authors);
      if (c && !facts.includes(c)) facts.push(c);
      continue;
    }
    explain.push(sent);
  }
  const leaderFactCount = aboutLeader ? facts.filter((x) => namesLeader(x) || /^(?:he|she|his|her|they|their)\b/i.test(x) || !DEFINITION.test(x)).length : facts.length;
  const readingParas = [...readingOut.entries()].slice(0, 2).map(([id, xs]) => `${readingLead(byId.get(id)!)} ${xs.map(endStop).join(" ")}`);
  const items = readingParas.length + facts.length + [...readingOut.values()].reduce((n, xs) => n + xs.length - 1, 0);
  const paras: string[] = [];
  if (explain.length) paras.push(explain.join(" "));
  paras.push(...readingParas);
  if (facts.length) paras.push(`${BACKGROUND_LABEL} ${facts.slice(0, 3).join(" ")}`);
  const asked = fittingQuestion(raw.question, { items, facts: facts.length, readings: readingParas.length, explain: explain.length > 0 });
  if (asked) paras.push(asked);
  return { paras: paras.slice(-4), leaderFacts: leaderFactCount, readingPoints: readingParas.length, aboutLeader };
}

/** Share of content words two sentences have in common (near-duplicate check). */
function overlap(a: string, b: string): number {
  const w = (t: string) => new Set(t.toLowerCase().match(/[a-z]{4,}/g) ?? []);
  const A = w(a);
  const B = w(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const x of A) if (B.has(x)) n++;
  return n / Math.min(A.size, B.size);
}

/** A question the model wrote, or nothing. Do not invent one. */
export function fittingQuestion(q: unknown, n: { items: number; facts: number; readings: number; explain?: boolean }): string {
  const asks = sentencesOf(cleanItem(q)).filter(isQuestion);
  let out = asks.length ? splitStackedAsk(asks[asks.length - 1]!) : "";
  if (out && THESIS_FOR_THEM.test(out)) out = "";
  if (out && /^which (?:one )?of (?:those|these|them)\b/i.test(out) && n.items < 2) out = "";
  return out ? capFirst(out) : "";
}

/** No solid facts after one retry: say so plainly and say where to look; never invent. */
export function noFactsReply(leader: string): string[] {
  return [
    `I don't have solid facts about ${leader} that I'd trust without guessing, so I won't make any up.`,
    `Good places to look: a biography or memoir, the company's own history page, or a business news archive through your library.`,
    `What have you already read or heard about ${leader}?`,
  ];
}

/** The one retry when a leader question came back with no leader facts. */
export const FACTS_RETRY_INSTRUCTION =
  "Your previous answer had no concrete facts about the leader the student asked about. Answer again: put 2-3 concrete, well-documented things that person actually did (actions, decisions, habits, with specifics) in leaderFacts, each standing alone, with no reading or author mentioned in them. If you genuinely don't know solid facts, return leaderFacts empty. Never invent.";

/**
 * QA 6:15 walk: one ghost-like sentence shouldn't sink a whole structured answer. A blocked part is
 * dropped (the background part fact by fact); the reply survives when real content is left.
 */
export function pruneGhostParas(paras: string[], ok: (t: string) => boolean): string[] {
  if (!paras.length) return [];
  const body = paras.slice(0, -1);
  const last = paras[paras.length - 1]!;
  const kept: string[] = [];
  for (const p of body) {
    if (ok(p)) {
      kept.push(p);
      continue;
    }
    if (p.startsWith(BACKGROUND_LABEL)) {
      const facts = sentencesOf(p.slice(BACKGROUND_LABEL.length)).filter(ok);
      if (facts.length) kept.push(`${BACKGROUND_LABEL} ${facts.join(" ")}`);
    }
  }
  if (!kept.length) return [];
  const isQ = isQuestion(last);
  if (!isQ || !ok(last)) return kept;
  return [...kept, last];
}
