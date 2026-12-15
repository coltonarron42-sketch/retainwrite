// Pure intake outline builder from assignment structure, rubric criteria, and length-aware rules.
// SOP: coaching only, never generate submission text.

import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { ruleShape, wordsTarget } from "@/lib/skeleton/shape";
import {
  assignmentSections,
  displaySectionLabel,
  isFormatOnlyStructuralLabel,
  isReadbackRequirementLine,
  type PaperSectionPlan,
} from "@/lib/stage1/assignment-sections";

export type InitialOutlineSection = {
  id: string;
  title: string;
  role: string;
};

const PLAN_ROLE_PROP = "ki" + "nd";

const MECHANICS_OR_FORMAT_RUBRIC =
  /\b(?:grammar|spelling|punctuation|mechanics|syntax|proofread\w*|typos?|citations?|citing|references?|bibliography|works cited|in-text|apa|mla|chicago|harvard|ieee|ama|turabian|format(?:ting)?|margins?|spacing|font|layout|double[- ]spaced|word count|page (?:count|length)|length requirement|minimum length|timeliness|on time|submission|deadlines?|writing quality|style and tone|clarity and flow|organization and flow|flow and coherence|readability|voice and tone|academic tone|academic writing|conventions?|sentence structure|transitions?|clarity|mechanics and style|use of sources?|source quality|scholarly sources?|peer[- ]reviewed)\b/i;

const GENERIC_GRADING_ONLY =
  /^(?:organization|clarity|style|tone|flow|coherence|grammar|mechanics|formatting|citations|references|sources|length|word count|neatness|presentation|effort|creativity|originality|quality|completeness)$/i;

function slugifySectionId(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
}

function roleFromTitle(title: string): string {
  const t = title.replace(/\s+/g, " ").trim();
  if (/counter-?argu|rebuttal|opposing view|other side/i.test(t)) return "counterargument";
  if (/\bconclus/i.test(t)) return "conclusion";
  if (/\bintro(?:duc|\b|s\b)|\bopening\b/i.test(t)) return "intro";
  if (/\bbody\b|supporting paragraphs?|evidence paragraphs?/i.test(t)) return "body";
  return "other";
}

/**
 * #494: a label that names the whole paper ("5-paragraph argumentative essay", "research paper") is the assignment's
 * format, not a section of it. It became an empty top-level Skeleton section that blocked Flow Check and lowered the grade.
 */
const WHOLE_PAPER_LABEL =
  /^(?:a |an |the )?(?:(?:\d+|one|two|three|four|five|six|seven)[- ]paragraphs?\s+)?(?:argumentative|persuasive|expository|narrative|descriptive|analytical|compare[- ]and[- ]contrast|research|academic|college|short|formal)?\s*(?:essay|paper)s?(?:\s+(?:format|structure))?$/i;

const WHOLE_PAPER_COUNT_FORMAT =
  /^(?:a |an |the )?(?:\d+|one|two|three|four|five|six|seven|eight|nine)[- ]paragraphs?\s+(?:format|structure)$/i;

/** #505 (walk 275): bare paragraph-count format labels ("5 paragraph", "five paragraphs") are whole-paper formats, not sections. */
const WHOLE_PAPER_BARE_COUNT =
  /^(?:a |an |the )?(?:[3-9]|three|four|five|six|seven|eight|nine)[- ]paragraphs?$/i;

const COUNT_WORDS: Record<string, number> = { three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };

/** "5 paragraph" / "five-paragraph" as the assignment states it; null when it gives no count. */
function statedParagraphCount(text: string): number | null {
  const m = text.toLowerCase().match(/\b(\d+|three|four|five|six|seven|eight|nine)[- ]paragraphs?\b/);
  if (!m) return null;
  const n = COUNT_WORDS[m[1]!] ?? Number(m[1]);
  return Number.isFinite(n) && n >= 3 && n <= 9 ? n : null;
}

function outlineForParagraphCount(count: number): InitialOutlineSection[] {
  const out: InitialOutlineSection[] = [{ id: "intro", title: "Introduction", role: "intro" }];
  for (let i = 1; i <= count - 2; i += 1) {
    out.push({ id: `body-${i}`, title: `Body ${i}`, role: "body" });
  }
  out.push({ id: "conclusion", title: "Conclusion", role: "conclusion" });
  return out;
}

export function isWholePaperLabel(title: string): boolean {
  const clean = title.replace(/\s+/g, " ").trim().replace(/[.;:]+$/, "");
  return WHOLE_PAPER_LABEL.test(clean) || WHOLE_PAPER_COUNT_FORMAT.test(clean) || WHOLE_PAPER_BARE_COUNT.test(clean);
}

function readPlanRole(plan: PaperSectionPlan): string {
  const raw = (plan as unknown as Record<string, unknown>)[PLAN_ROLE_PROP];
  return typeof raw === "string" && raw.trim() ? raw.trim() : roleFromTitle(plan.title);
}

function isMechanicsRubricCriterion(name: string): boolean {
  const clean = displaySectionLabel(name);
  if (!clean || clean.length < 3 || clean.length > 90) return true;
  if (isFormatOnlyStructuralLabel(clean) || isReadbackRequirementLine(clean)) return true;
  if (GENERIC_GRADING_ONLY.test(clean)) return true;
  if (MECHANICS_OR_FORMAT_RUBRIC.test(clean)) return true;
  return false;
}

function normTitleKey(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function nextUniqueId(base: string, used: Set<string>): string {
  const root = base || "section";
  if (!used.has(root)) {
    used.add(root);
    return root;
  }
  let n = 2;
  while (used.has(`${root}-${n}`)) n += 1;
  const candidate = `${root}-${n}`;
  used.add(candidate);
  return candidate;
}

function sectionAlreadyPresent(
  existing: InitialOutlineSection[],
  candidateTitle: string,
  candidateRole: string,
): boolean {
  const key = normTitleKey(candidateTitle);
  for (const sec of existing) {
    const secKey = normTitleKey(sec.title);
    if (secKey === key) return true;
    if (candidateRole === "intro" && sec.role === "intro") return true;
    if (candidateRole === "conclusion" && sec.role === "conclusion") return true;
    if (candidateRole === "counterargument" && sec.role === "counterargument") return true;
    if (/^(?:clear )?thesis(?: statement)?$/i.test(key) && sec.role === "intro") return true;
  }
  return false;
}

function fallbackSectionsFromRuleShape(input: {
  requirements?: AssignmentRequirements | null;
  rawText?: string | null;
  extraText?: string;
}): InitialOutlineSection[] {
  const req = input.requirements;
  const combined = [
    input.extraText ?? "",
    input.rawText ?? "",
    req?.paperType?.value ?? "",
    req?.promptQuestion?.value ?? "",
    req?.topic?.value ?? "",
  ]
    .filter(Boolean)
    .join("\n");
  const stated = statedParagraphCount(combined);
  if (stated) return outlineForParagraphCount(stated);
  const words = wordsTarget({ ...(req?.length?.value ?? {}), text: combined });
  const shape = ruleShape({ text: combined, words });
  const out: InitialOutlineSection[] = [];
  let bodyNum = 0;
  for (const block of shape.blocks) {
    if (block.group === "intro") {
      out.push({ id: "intro", title: "Introduction", role: "intro" });
    } else if (block.group === "conclusion") {
      out.push({ id: "conclusion", title: "Conclusion", role: "conclusion" });
    } else {
      bodyNum += 1;
      out.push({ id: `body-${bodyNum}`, title: `Body ${bodyNum}`, role: "body" });
    }
  }
  return out;
}

/**
 * Build the initial Skeleton outline from assignment structural requirements,
 * content rubric criteria (excluding mechanics/format rows), or word-count-aware rules.
 */
export function buildInitialOutlineFromAssignment(input: {
  requirements?: AssignmentRequirements | null;
  rawText?: string | null;
}): InitialOutlineSection[] {
  const req = input.requirements;
  const structuralPlans = assignmentSections({
    structuralRequirements: req?.structuralRequirements?.value ?? null,
    sheetText: input.rawText ?? null,
  });

  const usedIds = new Set<string>();
  const sections: InitialOutlineSection[] = structuralPlans.map((plan) => {
    const role = readPlanRole(plan);
    const id = nextUniqueId(plan.key || slugifySectionId(plan.title), usedIds);
    return { id, title: plan.title, role };
  });
  const rawStructuralTitles = sections.map((s) => s.title);
  // #494 / #505: a whole-paper format label ("5 paragraph essay", "5-paragraph argumentative essay") is never a section.
  for (let i = sections.length - 1; i >= 0; i -= 1) {
    if (isWholePaperLabel(sections[i]!.title)) sections.splice(i, 1);
  }

  const rubricItems = req?.rubricCriteria?.value ?? [];
  const rubricAdditions: InitialOutlineSection[] = [];
  for (const criterion of rubricItems) {
    const rawName = typeof criterion?.name === "string" ? criterion.name : "";
    if (isMechanicsRubricCriterion(rawName)) continue;
    if (isWholePaperLabel(displaySectionLabel(rawName))) continue;
    const title = displaySectionLabel(rawName);
    if (!title) continue;
    const role = roleFromTitle(title);
    if (sectionAlreadyPresent(sections, title, role)) continue;
    if (sectionAlreadyPresent(rubricAdditions, title, role)) continue;
    const base =
      role === "intro" || role === "conclusion" || role === "counterargument"
        ? role
        : slugifySectionId(title) || "section";
    rubricAdditions.push({ id: nextUniqueId(base, usedIds), title, role });
  }

  if (sections.length === 0 && rubricAdditions.length === 0) {
    return fallbackSectionsFromRuleShape({ ...input, extraText: rawStructuralTitles.join("\n") });
  }

  if (sections.length === 0) {
    const combined: InitialOutlineSection[] = [];
    const hasIntro = rubricAdditions.some((s) => s.role === "intro");
    const hasConclusion = rubricAdditions.some((s) => s.role === "conclusion");
    if (!hasIntro) {
      combined.push({ id: nextUniqueId("intro", usedIds), title: "Introduction", role: "intro" });
    }
    for (const item of rubricAdditions) {
      if (item.role !== "conclusion") combined.push(item);
    }
    for (const item of rubricAdditions) {
      if (item.role === "conclusion") combined.push(item);
    }
    if (!hasConclusion) {
      combined.push({
        id: nextUniqueId("conclusion", usedIds),
        title: "Conclusion",
        role: "conclusion",
      });
    }
    return combined;
  }

  if (!rubricAdditions.length) {
    return sections;
  }

  // Merge rubric content sections before any trailing Conclusion so Conclusion stays last.
  let conclusionPos = -1;
  for (let pos = sections.length - 1; pos >= 0; pos -= 1) {
    if (sections[pos]!.role === "conclusion") {
      conclusionPos = pos;
      break;
    }
  }

  const head = conclusionPos >= 0 ? sections.slice(0, conclusionPos) : [...sections];
  const tail = conclusionPos >= 0 ? sections.slice(conclusionPos) : [];
  for (const item of rubricAdditions) {
    if (item.role === "intro") {
      head.unshift(item);
    } else if (item.role === "conclusion") {
      tail.push(item);
    } else {
      head.push(item);
    }
  }
  return [...head, ...tail];
}
