import { inlineLabel, isReadingItem } from "@/lib/stage1/reading-label";
import {
  isStrongAnswerTaskPhrase,
  readbackReadingPhrase,
  readbackReadingPhraseFromRow,
} from "@/lib/stage1/readback-reading-label";
import {
  citationPagesFromSheet,
  courseFromSheet,
  lengthFromAssignmentSheet,
  readingApaLinesFromSheet,
  requiredSourcesFromSheet,
  sanitizeStoredSourceFields,
  isSourceRequirementBlurb,
} from "@/lib/stage1/sheet-facts";
import { gradedSentence } from "@/lib/stage1/readback-tidy";
import { oneQuipParas } from "@/lib/coach/quips";
/**
 * Pau (POW-pow) is the coach. After the assignment is read, Pau says
 * back what it understood in one conversational bubble, then asks for the one
 * most important missing thing, if any.
 * SOP: coaching only. These lines summarize the assignment sheet only; they
 * never contain paper content, theses or outlines.
 */
import { trustedInstructorName } from "@/lib/assignment/instructor";
import { plausibleTopic } from "@/lib/assignment/plausible";
import { emptyRequirements } from "@/lib/assignment/schema";
import { indefiniteArticle, withArticle } from "@/lib/copy/articles";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { isPlaceholderTopic, lengthFromWords } from "@/lib/assignment/parse-fallback";
import { soleNumberedTopicChoice } from "@/lib/assignment/paper-title";
import { asQuestion, cleanTopic, isQuestionTopic, topicMidSentence } from "@/lib/copy/topic-phrase";

import { displayWork, isGenericSourceRequirement, namedWorksFrom, readingsLine } from "@/lib/stage1/readings";
import {
  assignmentSectionsFromRequirements,
  isReadbackRequirementLine,
  kindOfSection,
} from "@/lib/stage1/assignment-sections";
import type { ReadbackPlain } from "@/lib/stage1/paper-context";
import { NOT_STATED } from "@/lib/stage1/summary-card";

export const COACH_NAME = "Pau";
/** For speech synthesis, which otherwise says "paw paw". */
export const COACH_NAME_SPOKEN = "Pow";

export type PauPauAsk = "topic" | "sources" | "length";

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

function count(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

function citationPhrase(req: AssignmentRequirements, sheetText = ""): string | null {
  if (/\bAPA\s*6(?:th)?(?:\s*ed\.?)?/i.test(sheetText)) return "APA 6th format";
  const style = req.citationStyle.value;
  if (!style) return null;
  if (style === "other") return req.citationStyleOther?.trim() ? `${req.citationStyleOther.trim()} format` : null;
  // Specific, as the sheet gives it: "MLA 9", "APA 7", "Chicago 17 notes-bibliography".
  const specific: Record<string, string> = {
    "Chicago 17 Notes": "Chicago 17 notes-bibliography",
    "Chicago 17 Author-Date": "Chicago 17 author-date",
  };
  return `${specific[style] ?? style} format`;
}

/** "PSYC 101 - Introduction to Psychology" → "PSYC 101"; plain names stay; sheet may extend with parenthetical or subtitle. */
function coursePhrase(req: AssignmentRequirements, sheetText = ""): string | null {
  const course = req.course.value?.replace(/\s+/g, " ").trim();
  if (!course) return null;
  const extended = courseFromSheet(course, sheetText);
  const base = extended ?? course;
  // UTSC-style codes (PSYD33H3S - …): keep the full course name including campus parenthetical.
  if (/^[A-Z]{2,5}\d{2,4}[A-Z][A-Z0-9]*\s*[-–]\s+/i.test(base)) return base;
  if (extended) return extended;
  const code = course.match(/^([A-Z]{2,5}\s?-?\d{2,4}[A-Z]?)\b/);
  if (code && course.length > code[1].length + 3) return code[1];
  return base.length > 80 ? base.slice(0, 80).replace(/\s+\S*$/, "") : base;
}

function instructorPhrase(req: AssignmentRequirements, sheetText = ""): string | null {
  const name = req.instructor?.value?.replace(/\s+/g, " ").trim();
  if (!name || name.length > 60) return null;
  const sheet = sheetText.replace(/\s+/g, " ").trim();
  if (!sheet) return name;
  return trustedInstructorName(sheetText, name);
}

function lengthPhrase(req: AssignmentRequirements): string | null {
  const length = req.length.value;
  if (!length) return null;
  const range = (a?: number, b?: number) =>
    a && b && a !== b ? `${a.toLocaleString("en-US")}–${b.toLocaleString("en-US")}` : a ? a.toLocaleString("en-US") : b ? b.toLocaleString("en-US") : null;
  const words = range(length.wordsMin, length.wordsMax);
  const pages = range(length.pagesMin, length.pagesMax);
  const type = paperNoun(req);
  if (pages) return `${indefiniteArticle(pages)} ${pages}-page ${type}`;
  if (words) return `${indefiniteArticle(words)} ${words}-word ${type}`;
  return null;
}

function paperNoun(req: AssignmentRequirements): string {
  const type = req.paperType.value?.toLowerCase().replace(/\s+/g, " ").trim();
  if (type && type.length <= 40 && /(essay|paper|report|reflection|analysis|review|memo|proposal|narrative|response)/.test(type)) {
    return type;
  }
  return "paper";
}

const CITATION_PAGE = /works cited|references? (page|list)|bibliography/i;

/** Required parts of the paper as short noun phrases (both lists: sheets file them either way). */
export function structurePhrases(req: AssignmentRequirements): string[] {
  const items = [...(req.structuralRequirements.value ?? []), ...(req.formattingRules.value ?? [])].map((item) =>
    item.replace(/\s+/g, " ").trim().replace(/[.;:]+$/, ""),
  );
  const out: string[] = [];
  const push = (phrase: string) => {
    if (!out.some((have) => have.toLowerCase() === phrase.toLowerCase())) out.push(phrase);
  };
  for (const item of items) {
    if (!item) continue;
    if (/title page|cover page/i.test(item)) push("a title page");
    else if (/\babstract\b/i.test(item)) push("an abstract");
    else if (/\bthesis\b/i.test(item))
      push(/intro|first paragraph|opening/i.test(item) ? "a clear thesis in your introduction" : "a clear thesis");
    else if (/counter-?argument|opposing view|other side/i.test(item)) push("a counterargument you answer");
    else if (/works cited/i.test(item)) push("a Works Cited page");
    else if (/bibliography/i.test(item)) push("a bibliography");
    else if (/references? (page|list)/i.test(item)) push("a References page");
    else if (/\bconclusion\b/i.test(item) && item.split(" ").length <= 4) push("a conclusion");
  }
  // Other short structural items that are already noun phrases ("an annotated outline").
  for (const item of req.structuralRequirements.value ?? []) {
    if (out.length >= 5) break;
    const text = item.replace(/\s+/g, " ").trim().replace(/[.;:]+$/, "").replace(/^(include|includes|including|add|write|have)\s+/i, "");
    if (!text || text.length > 60 || text.split(" ").length > 7) continue;
    if (/thesis|counter-?argument|works cited|references?|title page|abstract|conclusion|bibliography/i.test(text)) continue;
    if (/\b(should|must|will|needs? to|has to|have to|is|are)\b/i.test(text)) continue;
    const phrase = withArticle(text);
    if (phrase) push(phrase);
  }
  return out.slice(0, 5);
}

const COMMON_START =
  /^(?:A|An|The|One|Two|Three|Four|Five|At|Your|Clear|Specific|Use|Using|Discussion|Discuss|Analysis|Analyze|Examples?|Evidence|Citations?|References?|Personal|Original|In-text|Thesis|Introduction|Conclusion|Proper|Correct|Reflection|Explanation|Explain|Description|Describe|Comparison|Compare|Application|Apply|Strong|Relevant|Credible|Scholarly|Peer-reviewed|Sources?|How|What|Why|Whether|Identification|Identify|Connection|Connect|Connections|Organization|Grammar|Writing|Support|Supporting|Argument|Depth|Insight|Critical|Each|Both|Every|Real|Concrete|Well|Accurate|At least|Quality|Mechanics|Style|Structure|Formatting|Use of)\b(?!\s+[A-Z][a-z])/;

/** Key formatting worth saying out loud: spacing, font, margins (not the citation page). */
function formattingPhrase(req: AssignmentRequirements): string | null {
  const keep: string[] = [];
  for (const raw of req.formattingRules.value ?? []) {
    const item = raw.replace(/\s+/g, " ").trim().replace(/[.;:]+$/, "");
    // Length lives in the facts sentence only, so a corrected length never contradicts an old one here.
    if (/\b\d[\d,]*\s*(?:-|–|to)?\s*[\d,]*\s*(?:words?|pages?)\b/i.test(item)) continue;
    if (!item || CITATION_PAGE.test(item) || /title page|cover page|abstract|citation style|\b(mla|apa|chicago)\b/i.test(item)) continue;
    if (!/spac|font|pt\b|point|margin|times|arial|calibri|header|heading|page number|indent/i.test(item)) continue;
    if (item.length > 60) continue;
    keep.push(/^[A-Z][a-z]+\s+[A-Z]|^[A-Z]{2,}/.test(item) ? item : item.charAt(0).toLowerCase() + item.slice(1));
    if (keep.length >= 3) break;
  }
  return keep.length ? `Formatting: ${joinList(keep)}.` : null;
}

/** "Thesis & Argument (30%)", "Use of evidence" → "graded on thesis and argument, use of evidence…". */
function rubricPhrase(req: AssignmentRequirements): string | null {
  const names = (req.rubricCriteria.value ?? [])
    .map((c) =>
      c.name
        .replace(/\s*\(?\d+\s*(%|pts?|points)\)?/gi, "")
        .replace(/\s*[&/]\s*/g, " and ")
        .replace(/[:.\-–]+$/, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((name) => name && name.length <= 40)
    .map((name) => name.split(" ").map((w) => (/^[A-Z]{2,}$/.test(w) ? w : w.toLowerCase())).join(" "))
    .map((name) => name.replace(/\b(mla|apa|chicago)\b/gi, (m) => (m.toLowerCase() === "chicago" ? "Chicago" : m.toUpperCase())));
  if (!names.length) return null;
  return `You'll be graded on ${joinList(names.slice(0, 4))}.`;
}

/**
 * The named required source, shortened: `American Academy of Pediatrics. "School
 * Start Times for Adolescents." Pediatrics, 2014…` → `the American Academy of
 * Pediatrics' “School Start Times for Adolescents” (2014)`.
 */
export function namedSource(req: AssignmentRequirements): string | null {
  const all = namedSources(req);
  return all.length ? joinList(all.slice(0, 3)) : null;
}

/** Every named required source, each shortened (QA 11/23: the second one, Goleman's article, was dropped). */
export function namedSources(req: AssignmentRequirements): string[] {
  const sources = req.requiredSources.value;
  if (!sources) return [];
  const fromNotes = sources.notes?.replace(/^\s*must (include|use|cite):?\s*/i, "").trim();
  const fromTypes = sources.types?.match(/(?:including|one must be|must include)\s+(?:the\s+)?(.+)$/i)?.[1]?.trim();
  const raw = fromNotes || fromTypes;
  if (!raw) return [];
  return raw
    .split(/;\s*/)
    .filter((part) => !isSourceRequirementBlurb(part.replace(/\s+/g, " ").trim()))
    .map((part) => shortSource(part))
    .filter((x): x is string => Boolean(x));
}

function shortSource(raw: string): string | null {
  raw = raw.replace(/\s+/g, " ").trim();
  if (!raw) return null;
  if (isSourceRequirementBlurb(raw)) return null;
  if (/title page|cover page|reference list|works cited|bibliography/i.test(raw)) return null;
  if (isGenericSourceRequirement(raw)) return null;
  const title = (raw.match(/[“"]([^”"]{4,90})[”"]/) ?? raw.match(/(?:^|\s)['‘]([^'’]{4,90})['’](?=\s|$|[,.;)])/))?.[1]?.replace(/[.,]+$/, "");
  const year = raw.match(/\b(19|20)\d{2}\b/)?.[0];
  const author = raw.split(/[.(“"]/)[0]?.trim().replace(/,$/, "");
  if (title && author && author.length <= 60 && !author.includes(title) && !/['‘]/.test(author)) {
    const owner = `${/^the\b/i.test(author) ? "" : "the "}${author}${/s$/.test(author) ? "'" : "'s"}`;
    const lead = /^[A-Z][a-z]+,\s+[A-Z]/.test(author) ? `${author}'s` : owner; // "Smith, J." stays as is
    return `${lead} “${title}”${year ? ` (${year})` : ""}`;
  }
  if (raw.length <= 110) return /^(the|a|an)\b/i.test(raw) || /^[A-Z]/.test(raw) ? raw : `the ${raw}`;
  return raw.slice(0, 100).replace(/\s+\S*$/, "") + "…";
}

/** Readings for "A strong answer needs …" on the plain read-back. */
export function readbackStrongReadings(
  req: AssignmentRequirements,
  mustInclude: string[],
  sectionTitles: string[],
  sheetText = "",
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const titleKey = (label: string) =>
    label
      .replace(/\s*\([^)]*\)\s*$/, "")
      .replace(/[?,!.:;]+$/, "")
      .trim()
      .toLowerCase();
  const add = (label: string) => {
    const t = label.replace(/\s+/g, " ").trim();
    if (!t || !readbackMustIncludeItem(t) || isFormatRequirementPhrase(t)) return;
    const key = titleKey(t);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(t);
  };
  for (const line of readingApaLinesFromSheet(sheetText)) {
    const phrase = readbackReadingPhrase(line, sheetText);
    if (phrase) add(phrase);
  }
  for (const row of req.providedReadings.value ?? []) {
    const phrase = readbackReadingPhraseFromRow(row, sheetText);
    if (phrase) add(phrase);
  }
  for (const item of nonSectionMustInclude(mustInclude, sectionTitles)) {
    const phrase = readbackReadingPhrase(item, sheetText);
    if (phrase) add(phrase);
  }
  return out.slice(0, 5);
}

/** Saved readings with author/year when the student provided them. */
export function savedReadingsPhrase(req: AssignmentRequirements): string | null {
  const rows = req.providedReadings.value ?? [];
  const parts: string[] = [];
  for (const row of rows) {
    const title = row.title?.replace(/\s+/g, " ").trim();
    if (!title || isGenericSourceRequirement(title)) continue;
    const author = row.author?.trim();
    const year = row.year?.trim();
    if (author) parts.push(`${title} (${author}${year ? `, ${year}` : ""})`);
    else parts.push(title);
  }
  if (parts.length) return joinList(parts.slice(0, 5));
  return sourcesPhrase(req);
}

export function sourcesPhrase(req: AssignmentRequirements): string | null {
  const sources = req.requiredSources.value;
  if (!sources) return null;
  const named = namedSource(req);
  const n = sources.countMin;
  let base: string | null = null;
  const types = (sources.types ?? "").replace(/\s+/g, " ").trim();
  const notes = (sources.notes ?? "").replace(/\s+/g, " ").trim();
  const typed = types && types.length <= 120 && !isSourceRequirementBlurb(types) ? types : "";
  // Prefer the sheet's own wording when it already names the mix (QA #98: don't upgrade
  // "credible sources, including one peer-reviewed" into all peer-reviewed, and don't
  // re-append a generic "including" fragment as a named work).
  if (typed && (/including/i.test(typed) || (!n && !named))) {
    base = typed.replace(/^use\s+/i, "").replace(/\.$/, "");
    base = base.replace(/\b(\d{1,2})\b/g, (m, d) => (Number(d) <= 10 ? count(Number(d)) : m));
    base = base.charAt(0).toLowerCase() + base.slice(1);
  } else if (n) {
    const blob = `${types} ${notes}`;
    // Only call them all peer-reviewed when the sheet didn't just require one among credible/scholarly sources (QA #98).
    const includingOnePeer = /including\s+(?:one|a|1)\s+peer/i.test(blob);
    const kind = /peer/i.test(blob) && !includingOnePeer && !/credible|scholarly/i.test(blob)
      ? "peer-reviewed sources"
      : /scholarly/i.test(types) || (sources.scholarlyRequired && !/credible/i.test(blob))
        ? "scholarly sources"
        : "sources";
    base = `at least ${count(n)} ${n === 1 ? kind.replace(/s$/, "") : kind}`;
  }
  if (named && !(typed && /including/i.test(typed))) return base ? `${base}, including ${named}` : `${named} as a source`;
  return base;
}

function topicLine(req: AssignmentRequirements): string | null {
  const topic = cleanTopic(req.topic.value) || cleanTopic(req.promptQuestion.value);
  if (!topic || isPlaceholderTopic(topic)) return null;
  if (isQuestionTopic(topic)) return `The big question: ${asQuestion(topic)}`;
  const mid = topicMidSentence(topic).replace(/[\s?]+$/, "");
  return mid.length <= 160 ? `You'll be writing about ${mid}.` : null;
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`;
}

/** Case-insensitive dedupe for format leftovers ("a References page" vs "References page"). */
export function formatNeedKey(phrase: string): string {
  return phrase.replace(/\s+/g, " ").trim().toLowerCase().replace(/^(?:a|an|the)\s+/, "");
}

export function dedupeFormatNeeds(items: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const key = formatNeedKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function listSentence(prefix: string, items: string[]): string {
  const body = joinList(items.map((s) => s.replace(/\s+/g, " ").trim().replace(/[.;]+$/, "")).filter(Boolean));
  if (!body) return "";
  return /[?!]$/.test(body) ? `${prefix}${body}` : `${prefix}${body}.`;
}

const SAID_BACK = [
  "course",
  "instructor",
  "paperType",
  "topic",
  "promptQuestion",
  "length",
  "citationStyle",
  "requiredSources",
  "dueDate",
  "rubricCriteria",
  "structuralRequirements",
  "formattingRules",
] as const;

/**
 * Only facts we're sure of get said back: confirmed by the student, or read
 * with confidence ≥ 0.6 (the model read, or a labeled line). A topic must also
 * look like a topic. Everything else is left out, and Pau asks instead.
 */
export function trustedView(req: AssignmentRequirements, sheetText = ""): { view: AssignmentRequirements; skipped: number } {
  const empty = emptyRequirements();
  const view = { ...req };
  const soleTopic = soleNumberedTopicChoice(sheetText);
  let skipped = 0;
  for (const key of SAID_BACK) {
    const field = req[key] as { value: unknown; confidence: number; confirmed?: boolean } | undefined;
    if (!field || field.value == null || (Array.isArray(field.value) && !field.value.length)) continue;
    let ok = Boolean(field.confirmed) || field.confidence >= 0.6;
    if (ok && !field.confirmed && (key === "topic" || key === "promptQuestion") && typeof field.value === "string") {
      ok = plausibleTopic(field.value);
    }
    if (!ok) {
      if (key === "length" && sheetText) {
        const fromSheet = lengthFromAssignmentSheet(sheetText);
        if (fromSheet) {
          view.length = {
            value: fromSheet,
            source: "extracted",
            confirmed: Boolean(field.confirmed),
            confidence: 0.85,
          };
          continue;
        }
      }
      if (key === "requiredSources" && sheetText) {
        const fromSheet = requiredSourcesFromSheet(sheetText);
        const prior = (field.value ?? {}) as { countMin?: number; types?: string; notes?: string; scholarlyRequired?: boolean };
        if (fromSheet) {
          const cleaned = sanitizeStoredSourceFields(prior.types ?? "", prior.notes ?? "", sheetText);
          view.requiredSources = {
            value: {
              countMin: fromSheet.countMin,
              types: cleaned.types,
              notes: cleaned.notes,
              scholarlyRequired: prior.scholarlyRequired ?? false,
            },
            source: "extracted",
            confirmed: Boolean(field.confirmed),
            confidence: 0.85,
          };
          continue;
        }
      }
      Object.assign(view, { [key]: empty[key] });
      const countsSkipped =
        key === "topic" || key === "length" || key === "citationStyle" || key === "requiredSources" || key === "course";
      if (countsSkipped && !(key === "topic" && soleTopic)) skipped++;
    }
  }
  return { view, skipped };
}

/**
 * A small set of natural openers so the read-back doesn't always start the
 * same way. Every one fits a file upload as well as a pasted prompt (no
 * "Thanks, that helps.", which answers a reply, not a document). Picked by a stable seed (the paper id) so a reload says the same thing.
 * [lead-in, verb phrase before "<course>: <length>"].
 */
export const SUMMARY_OPENERS: ReadonlyArray<string> = [
  "Okay, I've read it.",
  "Got it.",
  "Alright, I read it through.",
  "Okay, I've gone through it.",
  "Okay, here's what I'm seeing.",
  "Okay, I've read it through.",
  "Alright, here's the gist.",
  "Great, I've got it.",
];

/**
 * Stable, well-mixed hash (FNV-1a + a final avalanche) so paper ids spread
 * evenly over the openers; the same paper always gets the same one.
 */
/**
 * The facts sentence, always a full sentence:
 * "This is for ENG 101 with Prof. Dana Ruiz: a 1,200 word essay in MLA 9 format."
 */
function factsWhatClause(what: string): string {
  let rest = what.charAt(0).toUpperCase() + what.slice(1);
  if (/^(?:An?|The)\s+\d[\d,]*[-–]?(?:page|word)/i.test(rest) && !/^(?:You|Write|This)\b/.test(rest)) {
    rest = `You'll write ${rest.charAt(0).toLowerCase() + rest.slice(1)}`;
  }
  return rest.endsWith(".") ? rest : `${rest}.`;
}

function factsSentence(course: string | null, instructor: string | null, what: string | null): string {
  const where = course && instructor ? `${course} with ${instructor}` : course ?? (instructor ? `${instructor}'s class` : null);
  if (where && what) {
    return `This is for ${where}. ${factsWhatClause(what)}`;
  }
  if (where) return `This is for ${where}.`;
  if (what) return `This is ${what}.`;
  return "";
}

export function openerIndex(seed: string | number | undefined): number {
  if (seed == null) return 0;
  if (typeof seed === "number") return Math.abs(Math.trunc(seed)) % SUMMARY_OPENERS.length;
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) % SUMMARY_OPENERS.length;
}

export type SummaryOptions = {
  pendingAsk?: PauPauAsk | null;
  seed?: string | number;
  /** Facts only: no lead-in ("Got it.") and no closing line. For re-confirming after a correction. */
  bare?: boolean;
  sheetText?: string;
};

/**
 * What Pau understood, as a few short chat bubbles, one idea each:
 * what it is → what it needs → how it's graded → when and what about → wrap-up.
 */
export function pauPauSummaryBubbles(full: AssignmentRequirements, opts: SummaryOptions = {}): string[] {
  const { view: req, skipped } = trustedView(full, opts.sheetText ?? "");
  const length = lengthPhrase(req);
  const citation = citationPhrase(req, opts.sheetText ?? "");
  const lead = SUMMARY_OPENERS[openerIndex(opts.seed)]!;
  const what = length
    ? `${length}${citation ? ` in ${citation}` : ""}`
    : citation
      ? `This assignment uses ${citation}`
      : null;
  const facts = factsSentence(coursePhrase(req, opts.sheetText ?? ""), instructorPhrase(req, opts.sheetText ?? ""), what);
  const opener = opts.bare ? facts : `${lead} ${facts}`.trim();

  const needs: string[] = [];
  const shape = structurePhrases(req);
  if (shape.length) needs.push(`You'll need ${joinList(shape)}.`);
  const sources = savedReadingsPhrase(req);
  if (sources) needs.push(`It calls for ${sources}.`);

  const graded: string[] = [];
  const formatting = formattingPhrase(req);
  if (formatting) graded.push(formatting);
  const rubric = rubricPhrase(req);
  if (rubric) graded.push(rubric);

  const whenWhat: string[] = [];
  const due = req.dueDate.value?.trim();
  // QA (Nov 25): never assume a year; say the date exactly as the sheet gives it.
  if (due && due.length <= 60 && /\d/.test(due)) whenWhat.push(`It's due ${due.replace(/^due:?\s*/i, "")}.`);
  const topic = topicLine(req);
  if (topic) whenWhat.push(topic);

  let first = opener;
  let close: string;
  if (skipped && opts.pendingAsk) {
    if (first === lead) first = "Okay, I read through it.";
    close = "I couldn't make out every detail on the sheet, so I'll check a couple of things with you.";
  } else {
    close = opts.pendingAsk ? "That covers most of it." : "You ready to get rolling?";
  }
  const tidy = (t: string) => t.replace(/\s+/g, " ").replace(/\.\./g, ".").trim();
  if (opts.bare) return [opener, needs.join(" "), graded.join(" "), whenWhat.join(" ")].map(tidy).filter(Boolean);
  // At most one quip in the read-back (QA 3:35 B): an opener quip drops "This is totally doable."
  return oneQuipParas([first, needs.join(" "), graded.join(" "), whenWhat.join(" "), close].filter(Boolean).map(tidy)).filter(Boolean);
}

/** How the student can answer the read-back: in their own words, in the same box. */
export const CONFIRM_INVITE = "If anything's off, just tell me in your own words.";
export const RECONFIRM_ASK = "Look right now? If so, we're ready to roll.";

/**
 * The read-back as ONE reply (PLAN.md 9): a few paragraphs in a single message,
 * ending with the one thing Pau needs, or the invitation to confirm.
 */

/** Keep a typed "in plain words" ask in step with the stored length after a correction (QA #98). */
export function syncAskLength(ask: string, req: AssignmentRequirements): string {
  const length = req.length.value;
  if (!ask || !length) return ask;
  const range = (a?: number, b?: number) =>
    a && b && a !== b ? `${a.toLocaleString("en-US")}–${b.toLocaleString("en-US")}` : a ? a.toLocaleString("en-US") : b ? b.toLocaleString("en-US") : null;
  const pages = range(length.pagesMin, length.pagesMax);
  const words = range(length.wordsMin, length.wordsMax);
  let out = ask;
  if (pages) {
    out = out.replace(/\b\d[\d,]*(?:\s*[-–]\s*\d[\d,]*)?-page\b/gi, `${pages}-page`);
    out = out.replace(
      /\b\d[\d,]*(?:\s*[-–]\s*\d[\d,]*)?\s+pages?\s+(paper|essay|report|research paper|assignment)\b/gi,
      `${pages}-page $1`,
    );
    out = out.replace(/\b\d[\d,]*(?:\s*[-–]\s*\d[\d,]*)?\s+pages?\b/gi, `${pages} pages`);
  } else if (words) {
    out = out.replace(/\b\d[\d,]*(?:\s*[-–]\s*\d[\d,]*)?-word\b/gi, `${words}-word`);
    out = out.replace(/\b\d[\d,]*(?:\s*[-–]\s*\d[\d,]*)?\s+words?\b/gi, `${words} words`);
  }
  return out;
}

export function readBackParas(
  full: AssignmentRequirements,
  opts: { pendingAsk?: PauPauAsk | null; seed?: string | number; plain?: ReadbackPlain | null; sheetText?: string; reconfirm?: boolean } = {},
): string[] {
  const pendingAsk =
    opts.pendingAsk !== undefined ? opts.pendingAsk : pauPauNextAsk(full, new Set(), opts.sheetText ?? "");
  const resolved = { ...opts, pendingAsk };
  const works = namedWorksFrom(full, opts.sheetText ?? "").filter((w) => !isReadbackRequirementLine(w.replace(/\s+/g, " ").trim()));
  const raw = readBackParasRaw(full, resolved);
  // Colton 1:54 R2: the material is asked for by name, right away.
  const paras = pendingAsk === "sources" && works.length ? raw.map((x) => x.replace(PAU_PAU_ASK_TEXT.sources, sourcesAskText(works))) : raw;
  if (pendingAsk === "sources" && works.length) return paras;
  // QA 6:03 AM: the read-back lists every required reading or handout.
  const line = readingsLine(works, paras.join(" "));
  if (!line) return paras;
  return [...paras.slice(0, -1), line, paras.at(-1)!];
}

function readBackParasRaw(
  full: AssignmentRequirements,
  opts: { pendingAsk?: PauPauAsk | null; seed?: string | number; plain?: ReadbackPlain | null; sheetText?: string; reconfirm?: boolean } = {},
): string[] {
  const items = pauPauSummaryBubbles(full, opts);
  const close = items.pop() ?? "";
  const body = items;
  // North star (Colton t161u): what's asked, what a strong answer needs and how it's graded, in plain words.
  if (opts.plain?.ask) {
    const p = opts.plain;
    const tidy = (x: string) => x.replace(/\s+/g, " ").replace(/[.;,\s]+$/, "").trim();
    // QA 3:06 minor: only a plain sentence-start word is lowercased; names keep their casing (Northouse, Daniel Goleman).
    const lower = (x: string) => (COMMON_START.test(x) ? x.charAt(0).toLowerCase() + x.slice(1) : x);
    // QA #84: a reading reads with the checklist's pinned label, here too.
    const list = (xs: string[]) => joinList(xs.map(tidy).map((x) => (isReadingItem(x) ? inlineLabel(x) : lower(x))).filter(Boolean));
    const facts = body[0] ?? "";
    // t265u: the read-back always names the sections, length and citation style the sheet gives,
    // plus what success looks like. The parts list used to drop out whenever "must include" was set.
    const { view } = trustedView(full, opts.sheetText ?? "");
    const plan = assignmentSectionsFromRequirements(view, { mustInclude: p.mustInclude, sheetText: opts.sheetText ?? "" });
    const sectionTitles = plan.map((s) => s.title);
    const listedAsSections = sectionTitles.length > 0;
    const leftover = listedAsSections
      ? readbackSections(view, [...p.mustInclude, ...sectionTitles])
      : readbackSections(view, p.mustInclude);
    const sectionsLine = listedAsSections
      ? listSentence("The paper's sections are ", sectionTitles)
      : `The paper's sections are ${NOT_STATED.charAt(0).toLowerCase() + NOT_STATED.slice(1)}.`;
    const formatLeftover = dedupeFormatNeeds([
      ...leftover.filter((item) => !isLengthOrCitationFact(item)),
      ...citationPagesFromSheet(opts.sheetText ?? ""),
    ]);
    const sources = sourcesPhrase(view);
    const sourcesLine = sources ? `It calls for ${sources}.` : "";
    const strong = readbackStrongReadings(view, p.mustInclude, sectionTitles, opts.sheetText ?? "").filter((item) => {
      if (!sourcesLine) return true;
      const key = item.toLowerCase().replace(/^(?:a|an|the|one)\s+/, "").trim();
      return !key || !sourcesLine.toLowerCase().includes(key);
    });
    const gradedItems = gradedLinesForReadback(view, p.graded, opts.sheetText ?? "");
    const plainParas = [
      [facts, citationGapLine(view, opts.pendingAsk ?? null)].filter(Boolean).join(" "),
      `In plain words, here's what it's asking: ${syncAskLength(p.ask, view).replace(/\s+/g, " ").trim()}`,
      [
        sectionsLine,
        formatLeftover.length ? `You'll also need ${joinList(formatLeftover)}.` : "",
        sourcesLine,
        strong.length ? `A strong answer needs ${joinList(strong.map(tidy).filter(Boolean))}.` : !sectionsLine ? (p.mustInclude.length ? `A strong answer needs ${list(p.mustInclude)}.` : body[1] ?? "") : "",
        gradedItems.length ? gradedSentence(gradedItems) : "",
      ]
        .filter(Boolean)
        .join(" "),
    ].filter(Boolean);
    const dueStored = view.dueDate.value?.trim();
    const due =
      dueStored && /\d/.test(dueStored)
        ? `It's due ${dueStored.replace(/^due:?\s*/i, "")}.`
        : body.slice(1).join(" ").match(/It's due [^.]+\./)?.[0];
    const askLine = opts.pendingAsk ? PAU_PAU_ASK_TEXT[opts.pendingAsk] : CONFIRM_INVITE;
    // After a correction: no new closing question (QA #98). Begin coaching stays the only CTA.
    const tail = opts.reconfirm
      ? `${due ? `${due} ` : ""}${askLine}`
      : `${due ? `${due} ` : ""}${close} ${askLine}`;
    return [...plainParas, tail.replace(/\s+/g, " ").trim()];
  }
  const paras = body.length > 2 ? [body.slice(0, 2).join(" "), body.slice(2).join(" ")] : body.length ? [body.join(" ")] : [];
  const ask = opts.pendingAsk ? PAU_PAU_ASK_TEXT[opts.pendingAsk] : CONFIRM_INVITE;
  paras.push(opts.reconfirm ? ask : `${close} ${ask}`.trim());
  return paras;
}


/** Length, citation style, and bare "format" facts already have their own lines (QA #105). */
export function isLengthOrCitationFact(item: string): boolean {
  const t = item.replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (/\b(apa|mla|chicago|turabian|harvard|ieee|vancouver)(?:\s*\d+)?(?:\s*(?:format|style|citation))?\b/i.test(t) && !/\bsources?\b/i.test(t)) return true;
  if (/\b(citation style|citation format|in-text citations?)\b/i.test(t)) return true;
  if (/\b\d+\s*[–-]?\s*(page|pages|word|words)\b|\b\d+-page\b|\bpage length\b|\bword count\b/i.test(t)) return true;
  if (/^(?:a\s+)?(?:\d+-)?(?:page|pages|word|words)\s+(?:response\s+)?(?:paper|essay|length)\b/i.test(t)) return true;
  return false;
}

/** Title page, references, and similar format lines are not "sources" in the read-back. */
export function isFormatRequirementPhrase(item: string): boolean {
  const t = item.replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (/title page|cover page|reference list|works cited|bibliography|running head|abstract page/i.test(t)) return true;
  if (/title page with the paper number/i.test(t)) return true;
  return false;
}

/** Drop model fragments that are not real reading titles (QA n=130 B). */
export function readbackMustIncludeItem(item: string): boolean {
  const t = item.replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (/^s\s+(?:protests|and)\b/i.test(t)) return false;
  if (/^[a-z]{1,2}\s+\S/.test(t) && !/^(?:a|an)\s/i.test(t)) return false;
  if (/^(?:explain|describe|discuss|analyze|write|argue)\s+how\b/i.test(t)) return false;
  if (isFormatRequirementPhrase(t)) return false;
  if (isStrongAnswerTaskPhrase(t)) return false;
  if (isReadbackRequirementLine(t)) return false;
  return true;
}

/** Success-criteria phrases that are not already listed as section titles. */
export function nonSectionMustInclude(mustInclude: string[], sectionTitles: string[]): string[] {
  const said = sectionTitles.join(" ").toLowerCase();
  return mustInclude.filter((item) => {
    if (!readbackMustIncludeItem(item)) return false;
    if (isLengthOrCitationFact(item)) return false;
    const kind = kindOfSection(item);
    if (kind === "intro" || kind === "body" || kind === "counterargument" || kind === "conclusion") return false;
    const key = item.toLowerCase().replace(/^(?:a|an|the)\s+/, "").trim();
    return !key || !said.includes(key);
  });
}

/** Every stored rubric line, including points, plus any extra graded phrases. */
function sheetFormatGradingClause(sheetText: string): string | null {
  const fromSheet =
    sheetText.match(/[^.\n]*\bdeviation from[^.\n]*one-point deduction[^.\n]*/i) ??
    sheetText.match(/[^.\n]*one-point deduction[^.\n]*format deviation[^.\n]*/i);
  if (!fromSheet) return null;
  return fromSheet[0]!
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.;]+$/, "")
    .replace(/^any deviation from this formatting will result in /i, "any deviation from the required formatting costs ");
}

function mentionsFormatGrading(lines: string[]): boolean {
  return lines.some((i) => /one-point deduction|format deviation/i.test(i));
}

function isBareFormatLabel(line: string): boolean {
  return /^(?:format|formatting)$/i.test(line.replace(/\s+/g, " ").trim());
}

/** Prefer concrete sheet grading (e.g. one-point format deductions) over a lone "format" label. */
export function gradedLinesForReadback(
  req: AssignmentRequirements,
  graded: string[],
  sheetText: string,
): string[] {
  let items = mergeGradedLines(req, graded);
  const sheetClause = sheetFormatGradingClause(sheetText);
  if (sheetClause) {
    const withoutFormat = items.filter((i) => !isBareFormatLabel(i) && !mentionsFormatGrading([i]));
    const touchedFormat = withoutFormat.length !== items.length;
    if (!items.length || touchedFormat) items = [...withoutFormat, sheetClause];
  } else {
    const blob = items.join(" ").trim().toLowerCase();
    if (blob === "format" || blob === "formatting") {
      const fromRules = (req.formattingRules.value ?? []).find((row) =>
        /one[- ]point deduction|format deviation/i.test(row),
      );
      if (fromRules) {
        return ["any deviation from the required formatting costs one point for each format deviation"];
      }
    }
  }
  return items;
}

export function mergeGradedLines(req: AssignmentRequirements, graded: string[] = []): string[] {
  const fromCard = (req.rubricCriteria.value ?? []).map((c) => {
    const name = c.name.replace(/\s+/g, " ").trim();
    if (!name) return "";
    if (c.weight != null && !/\d+\s*(?:pts?|points|%)/i.test(name)) return `${name} (${c.weight} pts)`;
    return name;
  }).filter(Boolean);
  const out: string[] = [...fromCard];
  for (const g of graded) {
    const t = g.replace(/\s+/g, " ").trim();
    if (!t) continue;
    if (out.some((h) => h.toLowerCase().includes(t.toLowerCase()) || t.toLowerCase().includes(h.toLowerCase().replace(/\s*\(\d+\s*pts\)$/i, "")))) continue;
    out.push(t);
  }
  return out;
}

/**
 * The required parts the sheet lists (structurePhrases), minus any the plain "must include" list
 * already names, so the read-back never says the same part twice.
 */
export function readbackSections(req: AssignmentRequirements, mustInclude: string[] = []): string[] {
  const said = mustInclude.join(" ").toLowerCase();
  const key = (phrase: string) =>
    phrase
      .toLowerCase()
      .replace(/^(?:a|an|the)\s+/, "")
      .replace(/\b(?:clear|page|you answer|in your introduction)\b/g, "")
      .trim();
  return structurePhrases(req).filter((phrase) => {
    const k = key(phrase);
    return !k || !said.includes(k);
  });
}

/**
 * When the sheet asks for sources but names no citation style, say so once and let them tell us
 * (never guess one). Null when a style is set, nothing calls for sources, or Pau is already asking
 * for something else.
 */
export function citationGapLine(req: AssignmentRequirements, pendingAsk: PauPauAsk | null): string | null {
  if (pendingAsk || req.citationStyle.value) return null;
  const s = req.requiredSources.value;
  const wantsSources = Boolean(s && (s.countMin || s.types?.trim() || s.notes?.trim() || s.scholarlyRequired));
  if (!wantsSources) return null;
  return "I didn't see a citation style on the sheet, so if your professor wants APA, MLA or another one, just tell me.";
}

/**
 * A short acknowledgement of the student's correction. Drops a model
 * restatement, a new question, or any invented source/rubric language (QA #98).
 */
type CorrectionDelta = {
  pagesMin?: number | null;
  pagesMax?: number | null;
  wordsMin?: number | null;
  wordsMax?: number | null;
  citationStyle?: string | null;
  dueDate?: string | null;
};

export function correctionAck(reply: string, updates?: CorrectionDelta | null): string {
  const brief = (reply ?? "").replace(/\s+/g, " ").trim();
  const looksLikeRewrite =
    /you'll need|in plain words|the paper's sections|look right now|peer-reviewed sources|you'll be graded|ready to (?:get )?roll/i.test(
      brief,
    );
  const tooLong = brief.split(/\s+/).filter(Boolean).length > 28;
  const hasQuestion = /\?/.test(brief);
  if (brief && !tooLong && !looksLikeRewrite && !hasQuestion) {
    return /[.!]$/.test(brief) ? brief : `${brief}.`;
  }
  return ackFromUpdates(updates) || "Got it.";
}

function ackFromUpdates(updates?: CorrectionDelta | null): string | null {
  if (!updates) return null;
  const bits: string[] = [];
  const pages = updates.pagesMin ?? updates.pagesMax;
  const words = updates.wordsMin ?? updates.wordsMax;
  if (pages) bits.push(pages === (updates.pagesMax ?? pages) ? `${pages} pages` : `${pages}–${updates.pagesMax} pages`);
  else if (words) {
    const max = updates.wordsMax ?? words;
    bits.push(words === max ? `${Number(words).toLocaleString("en-US")} words` : `${Number(words).toLocaleString("en-US")}–${Number(max).toLocaleString("en-US")} words`);
  }
  if (updates.citationStyle?.trim()) bits.push(updates.citationStyle.trim());
  if (updates.dueDate?.trim()) bits.push(`due ${updates.dueDate.trim()}`);
  if (!bits.length) return null;
  return `Got it, ${bits.join(", ")}.`;
}

/** Rebuild a plain read-back object from stored card facts only. */
export function plainFromStoredFacts(full: AssignmentRequirements, sheetText = "", prior?: ReadbackPlain | null): ReadbackPlain {
  const { view } = trustedView(full);
  const plan = assignmentSectionsFromRequirements(view, { mustInclude: prior?.mustInclude, sheetText });
  const ask = syncAskLength((prior?.ask || view.promptQuestion.value || view.topic.value || "").replace(/\s+/g, " ").trim(), view);
  return {
    ask,
    mustInclude: prior?.mustInclude?.length ? prior.mustInclude : [],
    graded: mergeGradedLines(view, prior?.graded ?? []),
    sections: plan.map((s) => s.title),
  };
}

/**
 * After a correction: a short ack, then the same deterministic read-back
 * rebuilt from stored facts plus the student's delta. Never a free rewrite,
 * never a new closing question (QA #98). Begin coaching stays the only CTA.
 */
export function reconfirmParas(
  full: AssignmentRequirements,
  pendingAsk: PauPauAsk | null,
  opts: { plain?: ReadbackPlain | null; sheetText?: string; ack?: string; updates?: CorrectionDelta | null } = {},
): string[] {
  const ack = opts.ack ? correctionAck(opts.ack, opts.updates) : "";
  const plain = opts.plain?.ask ? opts.plain : plainFromStoredFacts(full, opts.sheetText ?? "", opts.plain);
  const paras = readBackParas(full, {
    pendingAsk,
    plain: plain.ask ? plain : null,
    sheetText: opts.sheetText,
    reconfirm: true,
  });
  return [ack, ...paras].filter(Boolean);
}

/** The same read-back as one paragraph (read aloud, tests). */
export function pauPauSummary(full: AssignmentRequirements, opts: SummaryOptions = {}): string {
  return pauPauSummaryBubbles(full, opts).join(" ").replace(/\s+/g, " ").trim();
}

/** True when the sheet asks for sources the student has not given us yet. */
export function sourcesMissing(req: AssignmentRequirements): boolean {
  const sources = req.requiredSources.value;
  const asksForSources = Boolean(
    sources && (sources.countMin || sources.notes?.trim() || sources.types?.trim() || sources.scholarlyRequired),
  );
  const provided = (req.providedReadings.value ?? []).length + (req.providedSources?.value ?? []).length;
  return asksForSources && provided === 0;
}

/** The single most important missing thing, or null. Topic cannot be skipped. */
export function pauPauNextAsk(full: AssignmentRequirements, dismissed: ReadonlySet<PauPauAsk>, sheetText = ""): PauPauAsk | null {
  const req = trustedView(full, sheetText).view;
  let topic = cleanTopic(req.topic.value) || cleanTopic(req.promptQuestion.value);
  const soleChoice = soleNumberedTopicChoice(sheetText);
  if ((!topic || isPlaceholderTopic(topic)) && soleChoice) topic = soleChoice;
  if (!topic || isPlaceholderTopic(topic)) return "topic";
  // Named course readings only (a chapter, article, or textbook). A generic
  // "cite N sources / one peer-reviewed study" requirement is summary text, not an upload ask (QA #94).
  const haveMaterial = [...(req.providedReadings.value ?? []), ...(req.providedSources?.value ?? [])].some((r) => Boolean((r as { url?: string }).url) || (r as { origin?: string }).origin === "manual");
  const named = namedWorksFrom(req, sheetText);
  if (!dismissed.has("sources") && !haveMaterial && named.length > 0) return "sources";
  if (!dismissed.has("length") && !req.length.value) return "length";
  return null;
}

export const PAU_PAU_ASK_TEXT: Record<PauPauAsk, string> = {
  topic:
    "Hmm, I couldn't find the actual prompt or topic on the sheet. Can you paste the prompt, or tell me what the paper is about in a few words?",
  sources:
    "Do you have any of the sources: photos, a PDF, the relevant pages, or a link? Best summaries come from the exact material your professor is using.",
  length: "One thing I couldn't spot: how long does it need to be? Words or pages is fine.",
};

/** "1,200-1,500 words", "5 pages", "about 800" → a length value. */
export function lengthFromAnswer(text: string): { wordsMin?: number; wordsMax?: number; pagesMin?: number; pagesMax?: number; raw: string } | null {
  const raw = text.replace(/\s+/g, " ").trim();
  if (!raw) return null;
  const spoken = lengthFromWords(raw);
  if (spoken) return spoken;
  const nums = [...raw.replace(/(\d),(\d{3})/g, "$1$2").matchAll(/\d+/g)].map((m) => Number(m[0])).slice(0, 2);
  if (!nums.length) return { raw };
  const [a, b = nums[0]] = nums;
  if (/page/i.test(raw) || (a <= 30 && !/word/i.test(raw))) return { pagesMin: a, pagesMax: b, raw };
  return { wordsMin: a, wordsMax: b, raw };
}

/** Colton 1:54 R2: the marker every material request ends with (so it's asked once). */
export const SOURCES_MARKER = "Best summaries come from the exact material your professor is using.";

/** True when Pau already made this ask in what she said. */
export function askWasMade(said: string, key: PauPauAsk): boolean {
  return key === "sources" ? said.includes(SOURCES_MARKER) : said.includes(PAU_PAU_ASK_TEXT[key]);
}

/**
 * Colton 1:54 R2: a named chapter, book or reading is asked for right away, by name:
 * "It mentions Northouse Ch. 4. Can you upload photos, a PDF, or the relevant pages? Best summaries come from…"
 */
export function sourcesAskText(works: string[]): string {
  if (!works.length) return PAU_PAU_ASK_TEXT.sources;
  // "Memory Under Pressure by L" (an initial only) reads as “Memory Under Pressure”.
  const names = works.slice(0, 3).map((w) => displayWork(w.replace(/\s+by\s+[A-Z]\.?$/, "")));
  const list = names.length === 1 ? names[0]! : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`;
  return `It mentions ${list}. Can you upload photos, a PDF, or the relevant pages? ${SOURCES_MARKER}`;
}
