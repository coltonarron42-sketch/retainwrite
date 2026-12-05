// SOP: coaching only, never generate submission text.
// t294u / t295u: Stage 2 opens on a roadmap. Stored facts only. No invented rubric.

import { assignmentSections, capitalizeJobLead, coachingSectionsFromTitles, finishJobSentence, reusedSectionJob, sectionJob, sectionPlace, type PaperSectionPlan } from "@/lib/stage1/assignment-sections";
import { bodyPlan, lengthRange } from "@/lib/skeleton/tidy";

export type RoadmapRow = {
  key: string;
  title: string;
  job: string;
  estimate: string | null;
};

export type RoadmapInput = {
  assignmentText?: string | null;
  structural?: string[] | null;
  graded?: string[] | null;
  wordsMin?: number | null;
  wordsMax?: number | null;
  /** Hidden ghost shape: body count and job labels only. Never the hidden draft. */
  ghostBodies?: { title?: string | null; job?: string | null }[] | null;
  /** Names the student already typed, when the assignment named none. A stored job is the coaching job. */
  alreadyNamed?: Array<string | { title: string; job?: string | null; key?: string | null }> | null;
};

/** Shown while the final section jobs are still on their way. */
export const ROADMAP_JOBS_WAITING = "Writing each section's job…";

/** Titles stay. Job lines stay blank until the final jobs arrive. */
export function roadmapRowsWhileJobsLoad(rows: RoadmapRow[]): RoadmapRow[] {
  return rows.map((row) => ({ ...row, job: "" }));
}

/** A failed or timed-out job call keeps the role-line jobs already on the sections. */
export function sectionsAfterJobCall<T extends { key: string; needs: string }>(
  roleSections: T[],
  modelJobs: { key: string; job: string }[] | null,
  failed: boolean,
): T[] {
  if (failed || !modelJobs?.length) return roleSections;
  const byKey = new Map(modelJobs.map((job) => [job.key, job.job.trim()]));
  return roleSections.map((section) => {
    const job = byKey.get(section.key);
    return job ? { ...section, needs: job } : section;
  });
}

/** The job stored on the section. Roadmap and coaching both read this. */
export function storedSectionJob(section: { needs?: string | null; job?: string | null }): string {
  return finishJobSentence(capitalizeJobLead(section.needs ?? section.job ?? ""));
}

/** Roadmap rows from the sections already saved. Titles and jobs are not recomputed. */
export function roadmapFromStoredSections(
  sections: { key?: string | null; title: string; needs?: string | null; job?: string | null }[],
): { proposed: false; rows: RoadmapRow[]; lines: string[] } {
  const rows: RoadmapRow[] = sections.flatMap((section, index) => {
    const title = section.title.replace(/\s+/g, " ").trim();
    if (!title) return [];
    return [
      {
        key: section.key?.trim() || `section-${index + 1}`,
        title,
        job: storedSectionJob(section),
        estimate: null,
      },
    ];
  });
  const lines = [
    "Here's the paper, section by section. Each line is that section's job.",
    ...rows.map((row, index) => {
      const job = row.job.trim();
      return job ? `${index + 1}. ${row.title}. ${job}` : `${index + 1}. ${row.title}.`;
    }),
    "Does this order work? You can rename or reorder anything the assignment allows.",
  ];
  return { proposed: false, rows, lines };
}

const GENERIC_BODY = /^(?:(?:the |a )?body(?: paragraphs?)?(?: with evidence)?|supporting paragraphs?|evidence paragraphs?)$/i;
const RENAME_JUNK = /^(i\s+don'?t\s+know|idk|not\s+sure|whatever|you\s+pick|n\/?a|none|no\s+idea|help\s+me|just\s+write\s+it)$/i;

function namedEntries(
  raw: RoadmapInput["alreadyNamed"],
): { title: string; job: string; key?: string; stored: boolean }[] {
  return (raw ?? []).flatMap((item): { title: string; job: string; key?: string; stored: boolean }[] => {
    if (typeof item === "string") {
      const title = item.replace(/\s+/g, " ").trim();
      return title ? [{ title, job: "", stored: false }] : [];
    }
    const title = item.title.replace(/\s+/g, " ").trim();
    if (!title) return [];
    return [{ title, job: storedSectionJob({ job: item.job }), key: item.key?.trim() || undefined, stored: true }];
  });
}

function wordsOf(input: RoadmapInput): { low: number; high: number } | null {
  if (input.wordsMin || input.wordsMax) {
    const low = input.wordsMin || input.wordsMax || 0;
    const high = input.wordsMax || input.wordsMin || low;
    if (low >= 100) return { low, high };
  }
  return lengthRange(input.assignmentText ?? "");
}

function estimateFor(count: number, range: { low: number; high: number } | null): string | null {
  if (!range || count < 1) return null;
  const mid = Math.round((range.low + range.high) / 2);
  const share = Math.max(40, Math.round(mid / count));
  return `about ${share} words (an estimate)`;
}

/** A job line is a real summary. The section title is not repeated as its own job. */
export function sectionJobLine(title: string, summary: string | null | undefined): string {
  const job = (summary ?? "").replace(/\s+/g, " ").trim();
  const name = title.replace(/\s+/g, " ").trim();
  if (!job || job.toLowerCase() === name.toLowerCase()) return "";
  return finishJobSentence(capitalizeJobLead(job));
}

function jobFor(plan: PaperSectionPlan, graded: string[]): string {
  const title = plan.title.toLowerCase();
  const hit = graded.find((line) => {
    const g = line.toLowerCase();
    if (/intro|thesis/.test(title) && /intro|thesis/.test(g)) return true;
    if (/counter|rebut/.test(title) && /counter|rebut/.test(g)) return true;
    if (/conclu/.test(title) && /conclu/.test(g)) return true;
    if (/body|evidence|support/.test(title) && /evidence|body|support|source/.test(g)) return true;
    return false;
  });
  return sectionJobLine(plan.title, hit ?? plan.needs);
}

function row(plan: PaperSectionPlan, graded: string[], estimate: string | null): RoadmapRow {
  return { key: plan.key, title: plan.title, job: jobFor(plan, graded), estimate };
}

function expandBodies(plans: PaperSectionPlan[], count: number, ghost: { title?: string | null; job?: string | null }[]): PaperSectionPlan[] {
  const generic = plans.findIndex((p) => p.kind === "body" && GENERIC_BODY.test(p.title));
  const bodyCount = plans.filter((p) => p.kind === "body" || p.kind === "counterargument").length;
  if (generic < 0 || count <= bodyCount) return plans;
  const extra = count - bodyCount;
  const inserts: PaperSectionPlan[] = [];
  for (let i = 0; i < extra + 1; i += 1) {
    const g = ghost[i];
    const title = g?.title?.trim() && !/^paragraph \d+$/i.test(g.title) ? g.title.trim() : `Body ${i + 1}`;
    inserts.push({
      key: i === 0 ? "body" : `body-${i + 1}`,
      title,
      kind: "body",
      needs: g?.job?.trim() || "Develop one part of the argument",
    });
  }
  return [...plans.slice(0, generic), ...inserts, ...plans.slice(generic + 1)];
}

/** The first Stage 2 frame: sections in order, each with its job. Not a teach or a probe. */
export function buildStage2Roadmap(input: RoadmapInput): { proposed: boolean; rows: RoadmapRow[]; lines: string[] } {
  const graded = (input.graded ?? []).map((g) => g.trim()).filter(Boolean);
  const named = assignmentSections({
    structuralRequirements: input.structural ?? null,
    sheetText: input.assignmentText ?? "",
  });
  const ghost = (input.ghostBodies ?? []).filter((b) => (b.title || b.job || "").trim());
  const range = wordsOf(input);
  const plan = bodyPlan({ text: input.assignmentText ?? "", words: range?.low ?? input.wordsMin ?? null });
  const wantsCounter = /\bcounter-?argument\b|\brebuttal\b/i.test(input.assignmentText ?? "") || graded.some((g) => /counter|rebut/i.test(g));
  const bodyTarget = Math.max(ghost.length, wantsCounter ? plan.withCounter : plan.bodies, 1);

  let proposed = false;
  let plans: PaperSectionPlan[];
  if (named.length) {
    plans = expandBodies(named, bodyTarget, ghost);
  } else if (namedEntries(input.alreadyNamed).length) {
    plans = coachingSectionsFromTitles(
      namedEntries(input.alreadyNamed).map((item) => item.title),
      { exact: true },
    );
  } else {
    // The assignment named nothing. Do not invent Introduction, Body, or Conclusion.
    proposed = true;
    plans = [];
  }

  const estimate = estimateFor(plans.length, range);
  const namedJobs = namedEntries(input.alreadyNamed);
  const useStored = !named.length && namedJobs.some((item) => item.stored);
  const rows = useStored
    ? namedJobs.map((item, index) => ({
        key: item.key || (plans.length === namedJobs.length ? plans[index]!.key : `section-${index + 1}`),
        title: item.title,
        job: item.job,
        estimate,
      }))
    : plans.map((p) => row(p, graded, estimate));
  const opener = proposed
    ? "The assignment didn't name the sections. Name them in the order you want, and I'll use those exact names."
    : "Here's the paper, section by section. Each line is that section's job.";
  const lines = [
    opener,
    ...rows.map((r, i) => {
      const job = r.job.trim().replace(/[.!?…]+$/g, "").trim();
      const estimate = r.estimate ? ` ${r.estimate}.` : "";
      return job ? `${i + 1}. ${r.title}. ${job}${r.estimate ? `. ${r.estimate}` : ""}.` : `${i + 1}. ${r.title}.${estimate}`;
    }),
    "Does this order work? You can rename or reorder anything the assignment allows.",
  ];
  return { proposed, rows, lines };
}

/**
 * "Rename <existing title> to <new title>", or "as" in place of "to". The old title is the longest
 * section name that starts the command, so a title that itself contains
 * "to" still matches. The new title keeps the casing the student typed.
 */
export function renameByKnownTitle(flat: string, current: RoadmapRow[]): RoadmapRow[] | null {
  const head = flat.match(/^rename\s+/i);
  if (!head) return null;
  const rest = flat.slice(head[0].length);
  const lower = rest.toLowerCase();
  const titles = current
    .map((row, index) => ({ index, title: row.title.replace(/\s+/g, " ").trim() }))
    .filter((row) => row.title)
    .sort((a, b) => b.title.length - a.title.length);
  for (const row of titles) {
    if (!lower.startsWith(row.title.toLowerCase())) continue;
    const after = rest.slice(row.title.length);
    const next = after.match(/^\s+(?:to|as)\s+(.+)$/i);
    const to = next?.[1]?.replace(/\s+/g, " ").trim() ?? "";
    if (!to) continue;
    return current.map((item, i) =>
      i === row.index
        ? {
            ...item,
            title: to,
            job: sectionJob({
              title: to,
              previousTitle: item.title,
              previousJob: item.job,
              place: sectionPlace(i, current.length),
            }),
          }
        : item,
    );
  }
  return null;
}

/** A rename that didn't match a section. Names the titles that are on the roadmap. */
export function renameMissReply(text: string, current: RoadmapRow[]): string | null {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!/^rename\s+/i.test(flat)) return null;
  if (renameByKnownTitle(flat, current)) return null;
  const titles = current.map((row) => row.title.replace(/\s+/g, " ").trim()).filter(Boolean);
  const list = titles.length ? titles.join(", ") : "none yet";
  return `I couldn't find that section. The sections now are ${list}.`;
}

/** One title from a comma list. Oxford ", and " is stripped; inner "and" in a title is not. */
function roadmapListPart(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:and|&)\s+/i, "")
    .replace(/[.,;:]+$/, "")
    .trim();
}

/**
 * Rename or reorder.
 * A list splits on commas, semicolons, and new lines. The word "and" stays inside a title.
 * "Rename <existing> to <new>" changes that one section and leaves the rest in order.
 * Titles keep the typed casing. Each section gets its own job line, not the title repeated.
 * Empty or junk does not replace the list.
 */
export function adjustRoadmap(text: string, current: RoadmapRow[]): RoadmapRow[] | null {
  const raw = text.replace(/\r\n/g, "\n");
  const flat = raw.replace(/[ \t]+/g, " ").trim();
  if (!flat || RENAME_JUNK.test(flat.replace(/\s+/g, " "))) return null;

  const renamed = renameByKnownTitle(flat, current);
  if (renamed) return renamed;
  if (/^rename\s+/i.test(flat)) return null;

  const parts = raw
    .split(/[,;\n]+/)
    .map((part) => roadmapListPart(part))
    .filter(Boolean);
  if (!parts.length) return null;
  const plans = coachingSectionsFromTitles(parts, { exact: true });
  const estimate = current.find((row) => row.estimate)?.estimate ?? null;
  return parts.map((title, i) => {
    const place = sectionPlace(i, parts.length);
    const prior = current.find(
      (row) => row.title.replace(/\s+/g, " ").trim().toLowerCase() === title.replace(/\s+/g, " ").trim().toLowerCase(),
    );
    return {
      key: plans.length === parts.length ? plans[i]!.key : `section-${i + 1}`,
      title,
      job: reusedSectionJob(prior?.job, title, place, prior?.title) ?? sectionJob({ title, place }),
      estimate,
    };
  });
}

/**
 * The roadmap is the first Stage 2 frame only until the student confirms it.
 * Continue coaching after that opens the unfinished section, not the roadmap again.
 */
export function showStage2Roadmap(input: {
  roadmapConfirmed: boolean;
  sectionCount: number;
  roadmapOpen: boolean;
  entry: boolean;
}): boolean {
  if (input.roadmapConfirmed) return false;
  return input.sectionCount === 0 || input.roadmapOpen || input.entry;
}

/**
 * This looks right, Update the roadmap, and an empty rename box.
 * An empty box keeps the titles already on screen. It never invents a list.
 * Junk text does not replace a saved list. No titles and no usable text stays put.
 */
export function resolveRoadmapEdit(current: RoadmapRow[], draft: string): RoadmapRow[] | null {
  if (!draft.replace(/\s+/g, " ").trim()) return current.length ? current : null;
  return adjustRoadmap(draft, current) ?? (current.length ? current : null);
}
