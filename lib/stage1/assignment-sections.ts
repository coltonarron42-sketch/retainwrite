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
const FORMAT_ONLY = /^(?:an? |the )?((?:title|cover) page|works cited(?: page)?|references(?: page| list)?|bibliography|abstract)$/i;

/** Trim a sheet or student title. Never title-case: keep the wording they typed. */
export function displaySectionLabel(raw: string): string {
  const t = raw.replace(/\s+/g, " ").trim().replace(/[.;:]+$/, "").replace(/^(include|includes|including|add|write|have)\s+/i, "");
  return t;
}

export function kindOfSection(title: string): SectionKind | "format" {
  const t = title.replace(/\s+/g, " ").trim();
  if (FORMAT_ONLY.test(t)) return "format";
  if (/counter-?argu|rebuttal|opposing view|other side/i.test(t)) return "counterargument";
  if (/\bconclus/i.test(t)) return "conclusion";
  if (/\bintro(?:duc|\b|s\b)|\bopening\b/i.test(t) || (/^\s*(?:a |the )?(?:clear )?thesis\b/i.test(t) && !/\bbody\b/i.test(t))) return "intro";
  if (/\bbody\b|supporting paragraphs?|evidence paragraphs?/i.test(t)) return "body";
  return "other";
}

function defaultJob(kind: SectionKind, title: string): string {
  if (kind === "intro") return /thesis/i.test(title) ? "Introduce the work and state your thesis" : "Introduce the work";
  if (kind === "counterargument") return "Address a counterargument and rebuttal";
  if (kind === "conclusion") return "Close the paper";
  if (kind === "body") return "Develop the main examples";
  return "";
}

export type SectionRole = "opening" | "closing" | "counter" | "body" | "part";

/** A role line. It never repeats the section title. */
export function roleJob(role: SectionRole): string {
  if (role === "opening") return "The opening hooks the reader and says what the paper will argue.";
  if (role === "closing") return "The closing pulls the paper together and says why the point matters.";
  if (role === "counter") return "This part takes on the other side so the argument holds up.";
  if (role === "body") return "This part develops one main example and the evidence that shows it.";
  return "This part takes one piece of the argument and shows how it supports the point.";
}

function sectionRole(input: {
  title: string;
  previousTitle?: string | null;
  previousJob?: string | null;
}): SectionRole {
  const kind = kindOfSection(input.title);
  if (kind === "intro") return "opening";
  if (kind === "conclusion") return "closing";
  if (kind === "counterargument") return "counter";
  if (kind === "body") return "body";
  const prevKind = input.previousTitle ? kindOfSection(input.previousTitle) : "other";
  const prevJob = (input.previousJob ?? "").toLowerCase();
  if (prevKind === "intro" || /hook the reader|introduce the work|opening/.test(prevJob)) return "opening";
  if (prevKind === "conclusion" || /pulls the paper together|close the paper|closing/.test(prevJob)) return "closing";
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

/** A model line is kept only when it is a real job and does not repeat the title. */
export function acceptModelJob(job: string | null | undefined, title: string): string | null {
  const line = (job ?? "").replace(/\s+/g, " ").trim().replace(/[.]+$/g, "");
  const words = line.split(/\s+/).filter(Boolean);
  if (words.length < 4 || words.length > 24) return null;
  if (echoesTitle(line, title)) return null;
  return line;
}

function normJobTitle(title: string): string {
  return title.replace(/\s+/g, " ").trim().toLowerCase();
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
  /** A line from the model. Rejected when it repeats the title or is empty. */
  modelJob?: string | null;
}): string {
  const title = input.title.replace(/\s+/g, " ").trim();
  if (!title) return "";
  const previous = (input.previousJob ?? "").replace(/\s+/g, " ").trim();
  if (
    previous &&
    input.previousTitle &&
    previous.toLowerCase() !== title.toLowerCase() &&
    !echoesTitle(previous, title) &&
    sameSectionMeaning(input.previousTitle, title)
  ) {
    return capitalizeJobLead(previous);
  }
  const kind = kindOfSection(title);
  const model = acceptModelJob(input.modelJob, title);
  if (kind === "intro" || kind === "conclusion" || kind === "counterargument" || kind === "body") {
    return capitalizeJobLead(model ?? defaultJob(kind, title));
  }
  const role = sectionRole(input);
  if (model && (role === "part" || /open|clos|hook|pulls the paper|other side|example/i.test(model))) {
    return capitalizeJobLead(model);
  }
  return capitalizeJobLead(roleJob(role));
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

export function coachingSectionsFromTitles(titles: string[], opts?: { exact?: boolean }): PaperSectionPlan[] {
  const out: PaperSectionPlan[] = [];
  const used = new Set<string>();
  for (const raw of titles) {
    const title = opts?.exact
      ? raw.replace(/\s+/g, " ").trim().replace(/[.;:]+$/, "")
      : displaySectionLabel(raw);
    if (!title) continue;
    const kind = kindOfSection(title);
    if (kind === "format") continue;
    const key = uniqueKey(kind, title, used);
    used.add(key);
    out.push({ key, title, kind, needs: needsFor(kind, title) });
  }
  return out;
}

/** "Sections: Introduction with thesis; Body paragraphs…" from the sheet. */
export function sectionsFromSheet(sheetText: string): string[] {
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
