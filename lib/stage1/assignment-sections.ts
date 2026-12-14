/**
 * The paper's coaching sections, in the order the sheet (or the confirmed
 * summary) named them. Shared by the Stage 1 summary card and the Stage 2
 * loop / skeleton, so a Counterargument cannot drop out after Begin coaching.
 * SOP: coaching only, never generate submission text.
 */
import type { AssignmentRequirements } from "@/lib/assignment/schema";

export type SectionKind = "intro" | "body" | "counterargument" | "conclusion" | "other";

export type PaperSectionPlan = {
  key: string;
  title: string;
  kind: SectionKind;
  needs: string;
};

/** Format-only parts: not Stage 2 loop tabs. */
const FORMAT_ONLY =
  /^(?:an? |the )?((?:title|cover) page|works cited(?: page)?|references(?: page| list)?|reference list(?: in apa)?|bibliography|abstract)$/i;

const FORMAT_EXCLUSION_LEAD = /^(?:excluding|except|not including)\s+/i;

function formatOnlyFragment(fragment: string): boolean {
  const f = fragment.replace(/^(?:an?|the)\s+/i, "").trim();
  if (!f) return false;
  if (FORMAT_ONLY.test(f)) return true;
  if (/^works cited\b/i.test(f)) return true;
  if (/^references\b/i.test(f) && /\b(?:page|list|listing|cited)\b/i.test(f)) return true;
  if (/^(?:apa|mla|chicago|harvard)(?:\s+\d+(?:th)?(?:\s+edition|\s+ed\.?)?)?\s+reference\s+list$/i.test(f)) return true;
  if (/^reference\s+list(?:\s+in\s+.+)?$/i.test(f)) return true;
  if (/^reference\s+list\s*\([^)]+\)$/i.test(f)) return true;
  if (/^reference\s+page$/i.test(f)) return true;
  if (/^references\s+page$/i.test(f)) return true;
  return false;
}

/** True when every part of a structural label is only format (title page, reference list, etc.). */
export function isFormatOnlyStructuralLabel(title: string): boolean {
  let t = title.replace(/\s+/g, " ").trim().replace(/[.;:]+$/, "");
  t = t.replace(FORMAT_EXCLUSION_LEAD, "").trim();
  if (!t) return false;
  const parts = t.split(/\s*(?:;|,|\s+and\s+)\s*/i).map((p) => p.trim()).filter(Boolean);
  const check = parts.length ? parts : [t];
  return check.every((part) => formatOnlyFragment(part));
}

/** Trim a sheet or student title. Never title-case: keep the wording they typed. */
export function displaySectionLabel(raw: string): string {
  let t = raw.replace(/\s+/g, " ").trim().replace(/[.;:]+$/, "").replace(/^(include|includes|including|add|write|have)\s+/i, "");
  t = t.replace(/^\s*[-*•]\s+/, "").replace(/^\s*\d+[.)]\s+/, "");
  return t;
}

export function kindOfSection(title: string): SectionKind | "format" {
  const t = title.replace(/\s+/g, " ").trim();
  if (isFormatOnlyStructuralLabel(t)) return "format";
  if (/counter-?argu|rebuttal|opposing view|other side/i.test(t)) return "counterargument";
  if (/\bconclus/i.test(t)) return "conclusion";
  if (/\bintro(?:duc|\b|s\b)|\bopening\b/i.test(t) || (/^\s*(?:a |the )?(?:clear )?thesis\b/i.test(t) && !/\bbody\b/i.test(t))) return "intro";
  if (/\bbody\b|supporting paragraphs?|evidence paragraphs?/i.test(t)) return "body";
  return "other";
}

function defaultJob(kind: SectionKind, title: string): string {
  if (kind === "intro") {
    return /thesis/i.test(title)
      ? "This section opens the paper and states the thesis."
      : "This section opens the paper and says what it will argue.";
  }
  if (kind === "counterargument") return "This section takes on the other side so the argument holds up.";
  if (kind === "conclusion") return "This section closes the paper by pulling the argument together and saying why it matters.";
  if (kind === "body") return "This section develops the argument with one main example and the evidence that shows it.";
  return "";
}

export type SectionRole = "opening" | "closing" | "counter" | "body" | "part";

/** Where the section sits. Only the first may open the paper, and only the last may close it. */
export type SectionPlace = "first" | "middle" | "last";

export function sectionPlace(index: number, count: number): SectionPlace {
  if (count < 2) return "middle";
  if (index <= 0) return "first";
  if (index >= count - 1) return "last";
  return "middle";
}

/** Opener language belongs on the first section. Closer language belongs on the last. */
export function jobFitsPlace(job: string, place: SectionPlace): boolean {
  const line = job.toLowerCase();
  const opens = /\b(open|opens|opening)\b/.test(line) || /\bhooks the reader\b/.test(line);
  const closes = /\b(close|closes|closing)\b/.test(line) || /pulls the paper together/.test(line);
  if (place === "middle") return !opens && !closes;
  if (place === "first") return !closes;
  return !opens;
}

/** A role line. It never repeats the section title. */
export function roleJob(role: SectionRole): string {
  if (role === "opening") return "This section opens the paper and says what it will argue.";
  if (role === "closing") return "This section closes the paper by pulling the argument together and saying why it matters.";
  if (role === "counter") return "This part takes on the other side so the argument holds up.";
  if (role === "body") return "This part develops one main example and the evidence that shows it.";
  return "This part takes one piece of the argument and shows how it supports the point.";
}

function sectionRole(input: {
  title: string;
  previousTitle?: string | null;
  previousJob?: string | null;
  place?: SectionPlace | null;
}): SectionRole {
  if (input.place === "first") return "opening";
  if (input.place === "last") return "closing";
  if (input.place === "middle") {
    const mid = kindOfSection(input.title);
    if (mid === "counterargument") return "counter";
    if (mid === "body") return "body";
    return "part";
  }
  const kind = kindOfSection(input.title);
  if (kind === "intro") return "opening";
  if (kind === "conclusion") return "closing";
  if (kind === "counterargument") return "counter";
  if (kind === "body") return "body";
  const prevKind = input.previousTitle ? kindOfSection(input.previousTitle) : "other";
  const prevJob = (input.previousJob ?? "").toLowerCase();
  if (prevKind === "intro" || /hook the reader|introduce the work|opens the paper|opening/.test(prevJob)) return "opening";
  if (prevKind === "conclusion" || /pulls the paper together|closes the paper|close the paper|closing/.test(prevJob)) return "closing";
  if (prevKind === "counterargument" || /other side|counterargument/.test(prevJob)) return "counter";
  if (prevKind === "body" || /main example|develop the main/.test(prevJob)) return "body";
  return "part";
}

export function echoesTitle(job: string, title: string): boolean {
  const name = title.replace(/\s+/g, " ").trim().toLowerCase();
  if (name.length < 3) return false;
  return job.toLowerCase().includes(name);
}

/** Capitalize a job line's first letter. Titles are never passed through this. */
export function capitalizeJobLead(job: string): string {
  const line = job.replace(/\s+/g, " ").trim();
  if (!line) return "";
  const first = line.charAt(0);
  if (first.toLowerCase() === first.toUpperCase()) return line;
  return first.toUpperCase() + line.slice(1);
}

/** One final period. The words stay as written. */
export function finishJobSentence(job: string): string {
  const line = job.replace(/\s+/g, " ").trim();
  if (!line) return "";
  const words = line.replace(/[.!?…]+$/g, "").trim();
  return words ? `${words}.` : line;
}

/** A closer may name the section, as in "The conclusion ties the argument together." Other jobs may not repeat the title. */
function naturalCloserWording(line: string): boolean {
  return /\b(close|closes|closing|conclusion)\b/.test(line.toLowerCase()) || /pulls the paper together/.test(line.toLowerCase());
}

/** "Introduce the thesis…" is a command, not a sentence. "Shows how…" and "The conclusion ties…" are not. */
const IMPERATIVE_LEAD =
  /^(?:introduce|open|state|explain|show|describe|discuss|argue|hook|close|summarize|summarise|develop|tell|give|write|start|begin|end|present|outline|support|address|examine|explore|analyze|analyse|define|establish|preview|connect|tie|pull|make|say|set|lay|wrap|compare|contrast|name|use|keep|add|include|focus|build|restate|clarify|highlight|illustrate|demonstrate|prove|defend|challenge|acknowledge|concede|refute|link|frame|ground|mention|note|offer|provide|identify|consider|reflect|remind|cover|trace|follow|lead|finish|conclude|bring|draw|avoid|do|don't|dont)\b/i;

export function imperativeFragment(line: string): boolean {
  return IMPERATIVE_LEAD.test(line.replace(/\s+/g, " ").trim());
}

/** A full coaching sentence names its subject: "This section…" or "The conclusion…". */
export function fullCoachingSentence(line: string): boolean {
  return /^(?:this|that|these|those|the|a|an|it|they|each|every|its)\b/i.test(line.replace(/\s+/g, " ").trim());
}

/** A model line is kept only when it is a real job and does not repeat the title. */
export function acceptModelJob(job: string | null | undefined, title: string): string | null {
  const line = (job ?? "").replace(/\s+/g, " ").trim().replace(/[.]+$/g, "");
  const words = line.split(/\s+/).filter(Boolean);
  if (words.length < 4 || words.length > 24) return null;
  if (imperativeFragment(line)) return null;
  if (echoesTitle(line, title) && !naturalCloserWording(line)) return null;
  return line;
}

function normJobTitle(title: string): string {
  return title.replace(/\s+/g, " ").trim().toLowerCase();
}

function sameJobTitle(previousTitle: string | null | undefined, title: string): boolean {
  const next = normJobTitle(title);
  const prev = normJobTitle(previousTitle ?? "");
  return Boolean(next) && prev === next;
}

/**
 * A model line kept when the same title is submitted again.
 * Rejected lines (imperative, wrong place, or a first section that is not a sentence) return null.
 */
export function reusedSectionJob(
  previousJob: string | null | undefined,
  title: string,
  place: SectionPlace | null | undefined,
  previousTitle?: string | null,
): string | null {
  if (!sameJobTitle(previousTitle, title)) return null;
  const line = acceptModelJob(previousJob, title);
  if (!line) return null;
  if (place && !jobFitsPlace(line, place)) return null;
  if (place === "first" && !fullCoachingSentence(line)) return null;
  return finishJobSentence(capitalizeJobLead(line));
}

function sameSectionMeaning(oldTitle: string, newTitle: string): boolean {
  const a = normJobTitle(oldTitle);
  const b = normJobTitle(newTitle);
  if (!a || !b) return false;
  if (a === b) return true;
  const ka = kindOfSection(oldTitle);
  const kb = kindOfSection(newTitle);
  if (ka === "other" || kb === "other" || ka === "format" || kb === "format") return false;
  return ka === kb && defaultJob(ka, oldTitle) === defaultJob(kb, newTitle);
}

/**
 * The one-line job for a section. Default kinds use the same lines as the sheet.
 * A rename keeps that job when the meaning did not change.
 */
export function sectionJob(input: {
  title: string;
  assignmentText?: string | null;
  thesis?: string | null;
  plan?: string | null;
  previousTitle?: string | null;
  previousJob?: string | null;
  /** First opens, last closes, middle develops. Omit only for a section with no neighbors. */
  place?: SectionPlace | null;
  /** A line from the model. Rejected when it repeats the title or is empty. */
  modelJob?: string | null;
}): string {
  const title = input.title.replace(/\s+/g, " ").trim();
  if (!title) return "";
  const done = (job: string) => finishJobSentence(capitalizeJobLead(job));
  const previous = (input.previousJob ?? "").replace(/\s+/g, " ").trim();
  if (
    previous &&
    input.previousTitle &&
    previous.toLowerCase() !== title.toLowerCase() &&
    !echoesTitle(previous, title) &&
    sameSectionMeaning(input.previousTitle, title) &&
    (!input.place || jobFitsPlace(previous, input.place))
  ) {
    return done(previous);
  }
  const model = acceptModelJob(input.modelJob, title);
  const modelFits = model && (!input.place || jobFitsPlace(model, input.place)) ? model : null;
  const modelOk = modelFits && input.place === "first" && !fullCoachingSentence(modelFits) ? null : modelFits;
  if (input.place === "first") {
    const opener = kindOfSection(title) === "intro" ? defaultJob("intro", title) : roleJob("opening");
    return done(modelOk ?? opener);
  }
  if (input.place === "last") {
    const closer = kindOfSection(title) === "conclusion" ? defaultJob("conclusion", title) : roleJob("closing");
    return done(modelOk ?? closer);
  }
  if (input.place === "middle") {
    const mid = kindOfSection(title);
    const fallback = mid === "counterargument" ? defaultJob(mid, title) : mid === "body" ? defaultJob(mid, title) : roleJob("part");
    return done(modelOk ?? fallback);
  }
  const kind = kindOfSection(title);
  if (kind === "intro" || kind === "conclusion" || kind === "counterargument" || kind === "body") {
    return done(modelOk ?? defaultJob(kind, title));
  }
  const role = sectionRole(input);
  if (modelOk && (role === "part" || /open|clos|hook|pulls the paper|other side|example/i.test(modelOk))) {
    return done(modelOk);
  }
  return done(roleJob(role));
}

/** A saved model line. The generic fallback is not one, so the first generation still asks the model. */
export function savedSectionJob(
  job: string | null | undefined,
  title: string,
  place: SectionPlace | null | undefined,
): string | null {
  const kept = reusedSectionJob(job, title, place, title);
  if (!kept) return null;
  if (kept === sectionJob({ title, place })) return null;
  return kept;
}

function needsFor(kind: SectionKind, title: string): string {
  return sectionJob({ title });
}

function uniqueKey(kind: SectionKind, title: string, used: Set<string>): string {
  const base =
    kind === "intro"
      ? "intro"
      : kind === "conclusion"
        ? "conclusion"
        : kind === "counterargument"
          ? "counterargument"
          : kind === "body"
            ? "body"
            : slug(title) || "section";
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

function slug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
}

/** Sheet requirement lines that are not coaching sections or strong-answer readings (QA n=133 C). */
export function isReadbackRequirementLine(title: string): boolean {
  const t = title.replace(/\s+/g, " ").trim();
  if (!t) return true;
  if (/^at least\b/i.test(t)) return true;
  if (/\b(?:paraphrase|summary|direct quotation|quotation)\b/i.test(t) && /\b(?:speech|writing|analyzing)\b/i.test(t)) {
    return true;
  }
  return false;
}

const PART_WORD = /\b(?:intro\w*|body|conclus\w*|paragraphs?|sections?|thesis|summary|analysis|counter\w*|rebuttal)\b/i;

/** Rubric rules about the whole paper (title wording, point of view), not a part to coach (P1 #436). */
function isWholePaperRuleLine(title: string): boolean {
  const t = title.replace(/\s+/g, " ").trim();
  if (PART_WORD.test(t)) return false;
  if (/\btitle\b/i.test(t) && !/\btitle page\b/i.test(t)) return true;
  if (/\b(?:first|second|third)[- ]person\b|\bpoint of view\b|\bcontractions?\b/i.test(t)) return true;
  return false;
}

function skipCoachingSectionLabel(title: string): boolean {
  return isReadbackRequirementLine(title) || isWholePaperRuleLine(title);
}

export function coachingSectionsFromTitles(titles: string[], opts?: { exact?: boolean }): PaperSectionPlan[] {
  const out: PaperSectionPlan[] = [];
  const used = new Set<string>();
  for (const raw of titles) {
    const title = opts?.exact
      ? raw.replace(/\s+/g, " ").trim().replace(/[.;:]+$/, "")
      : displaySectionLabel(raw);
    if (!title || skipCoachingSectionLabel(title)) continue;
    const kind = kindOfSection(title);
    if (kind === "format") continue;
    const key = uniqueKey(kind, title, used);
    used.add(key);
    out.push({ key, title, kind, needs: needsFor(kind, title) });
  }
  return out;
}

/** Dash bullets after "break down … into … parts" (QA n=134 C). */
export function analysisPartsFromSheet(sheetText: string): string[] {
  const text = sheetText.replace(/\r\n/g, "\n");
  const lead = /break down your (?:analysis|paper) into (?:three|\d+) parts?/i.exec(text);
  if (!lead) return [];
  const tail = text.slice(lead.index! + lead[0].length);
  const countMatch = /into\s+(three|\d+)\s+parts?/i.exec(lead[0]!);
  const limit =
    countMatch?.[1]?.toLowerCase() === "three" ? 3 : countMatch?.[1] ? Number(countMatch[1]) : 8;
  const out: string[] = [];
  for (const m of tail.matchAll(/^\s*[-–•]\s*([^\n]+)/gm)) {
    const line = m[1]!.trim();
    if (
      !line ||
      /^(?:SOURCE REQUIREMENT|Page length|FORMAT)\b/i.test(line) ||
      /^At least (?:two|\d+) sources?\b/i.test(line)
    ) {
      break;
    }
    if (limit && out.length >= limit) break;
    const label = /^The\s+(.+?):\s*/i.exec(line)?.[1]?.trim() ?? line.split(":")[0]!.trim();
    if (label.length >= 3) out.push(label.replace(/\s+/g, " "));
  }
  return out;
}

/** "Sections: Introduction with thesis; Body paragraphs…" from the sheet. */
export function sectionsFromSheet(sheetText: string): string[] {
  const parts = analysisPartsFromSheet(sheetText);
  if (parts.length) return parts;
  const t = (sheetText ?? "").replace(/\s+/g, " ").trim();
  if (!t) return [];
  const line = t.match(/\b(?:sections?|structure|organization|outline)\s*:\s*(.+?)(?=\.\s+[A-Z]|\.?$)/i);
  if (!line?.[1]) return [];
  return line[1]
    .split(/\s*;\s*|\s*(?:,| and )\s*(?=[A-Z])/)
    .map((p) => p.replace(/[.,;\s]+$/, "").trim())
    .filter((p) => p.length >= 3);
}

/**
 * Coaching sections in sheet order. Prefers a labeled Sections list or
 * structuralRequirements. Never invents a section the sheet did not name
 * (QA #99: no default Introduction / Body / Conclusion).
 */
export function assignmentSections(input: {
  structuralRequirements?: string[] | null;
  mustInclude?: string[] | null;
  /** Student-named coaching sections when the sheet named none. Not mustInclude (format/length/citation). */
  namedByStudent?: string[] | null;
  sheetText?: string | null;
}): PaperSectionPlan[] {
  const fromStruct = (input.structuralRequirements ?? []).map((s) => s.trim()).filter(Boolean);
  const fromSheet = sectionsFromSheet(input.sheetText ?? "");
  const primary = fromStruct.length >= fromSheet.length ? fromStruct : fromSheet;
  const backup = fromStruct.length >= fromSheet.length ? fromSheet : fromStruct;
  let plan = coachingSectionsFromTitles(primary.length ? primary : backup);
  if (plan.length < 2 && backup.length) {
    const other = coachingSectionsFromTitles(backup);
    if (other.length > plan.length) plan = other;
  }
  // Student-named sections (Stage 2 empty-sections path) when the sheet named none.
  if (!plan.length) plan = coachingSectionsFromTitles(input.namedByStudent ?? [], { exact: true });
  return plan;
}

export function assignmentSectionsFromRequirements(
  req: Pick<AssignmentRequirements, "structuralRequirements"> | null | undefined,
  extra?: { mustInclude?: string[] | null; sheetText?: string | null; namedByStudent?: string[] | null },
): PaperSectionPlan[] {
  return assignmentSections({
    structuralRequirements: req?.structuralRequirements?.value ?? null,
    mustInclude: extra?.mustInclude,
    namedByStudent: extra?.namedByStudent,
    sheetText: extra?.sheetText,
  });
}
