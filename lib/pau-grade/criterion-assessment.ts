import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { isWholePaperLabel } from "@/lib/skeleton/intake-outline";
import { gradingBasisFromRequirements } from "@/lib/pau-grade/grading-basis";
import { normalizeRubricWeights, weightedTotalPercent } from "@/lib/pau-grade/weighted-total";
import type {
  PauGradeCriterionHighlight,
  PauGradeCriterionResult,
  PauGradeSectionResult,
} from "@/lib/pau-grade/types";
import {
  isAiCheckerGeneralGoalsRequirements,
  mechanicsIssueFromDraftTexts,
  mechanicsWorksFromDraftTexts,
  PAU_GENERAL_WRITING_CRITERION_DEFS,
} from "@/lib/pau-grade/general-writing-criteria";
import { MECHANICS_LOW_SCORE_NO_ISSUE_MESSAGE } from "@/lib/pau-grade/mechanics-draft-note";
import { truncateCriterionSnippet } from "@/lib/pau-grade/criterion-snippet";
import { PAU_GRADE_UNDETAILED_RUBRIC_NOTE } from "@/lib/pau-grade/regrade-messages";

export const BIGGEST_OPPORTUNITY_WHY =
  "This is your lowest row, so it's where the most points are still on the table.";

export function sectionKeysForCriterion(
  criterionIndex: number,
  criterionCount: number,
  sectionKeys: string[],
): string[] {
  if (!sectionKeys.length) return [];
  if (criterionCount <= 1) return [...sectionKeys];
  return sectionKeys.filter((_, index) => index % criterionCount === criterionIndex);
}

function averageScore(rows: PauGradeSectionResult[], keys: string[]): number {
  const keySet = new Set(keys);
  const scores = rows.filter((row) => keySet.has(row.sectionKey)).map((row) => row.scorePercent);
  if (!scores.length) {
    return rows.length ? Math.round(rows.reduce((sum, row) => sum + row.scorePercent, 0) / rows.length) : 0;
  }
  return Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);
}

export function normalizeCriterionLine(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** When works and missing collapse to the same line (common after regrade), use a gap note or omit. */
export function criterionMissingAfterDedupe(
  works: string,
  missing: string,
  scorePercent: number,
): string {
  if (normalizeCriterionLine(works) !== normalizeCriterionLine(missing)) return missing;
  if (scorePercent >= 85) return "";
  if (scorePercent >= 70) {
    return "Add clearer evidence and specificity in your own words to close the remaining gap.";
  }
  if (scorePercent >= 50) {
    return "Build out this criterion with more complete draft material in your own words.";
  }
  return "This criterion still needs substantive draft text before it can meet the bar.";
}

function summarizeWorks(rows: PauGradeSectionResult[], keys: string[]): string {
  const keySet = new Set(keys);
  const linked = rows.filter((row) => keySet.has(row.sectionKey));
  if (!linked.length) {
    return "You have draft material in the sections tied to this criterion.";
  }
  const strongest = [...linked].sort((a, b) => b.scorePercent - a.scorePercent)[0]!;
  const note = strongest.note.replace(/\s+/g, " ").trim();
  return `${strongest.title} (${strongest.scorePercent}%): ${note}`.slice(0, 240);
}

/** True when works would echo the gap line or the same quoted sentence. */
export function worksOverlapsMissing(works: string, missing: string): boolean {
  if (!missing.trim()) return false;
  if (normalizeCriterionLine(works) === normalizeCriterionLine(missing)) return true;
  const missingQuote = missing.match(/"([^"]+)"/)?.[1]?.trim();
  const worksQuote = works.match(/"([^"]+)"/)?.[1]?.trim();
  if (missingQuote && worksQuote && missingQuote === worksQuote) return true;
  if (missingQuote && works.includes(missingQuote)) return true;
  const noteFromWorks = works.replace(/^[^:()]+(\(\d+%\))?:\s*/, "").trim();
  if (noteFromWorks.length >= 12 && normalizeCriterionLine(missing).includes(normalizeCriterionLine(noteFromWorks))) {
    return true;
  }
  return false;
}

type SectionMeta = { key: string; title: string; kind?: string; status?: string | null };

function isIntroSection(sec: SectionMeta): boolean {
  return (
    sec.kind === "intro" ||
    /^(?:intro|introduction|thesis|opening)\b/i.test(sec.key) ||
    /^(?:intro|introduction|thesis|opening)\b/i.test(sec.title)
  );
}

function isConclusionSection(sec: SectionMeta): boolean {
  return (
    sec.kind === "conclusion" ||
    /^(?:conclu|closing|ending)/i.test(sec.key) ||
    /^(?:conclu|closing|ending)/i.test(sec.title)
  );
}

function isBodySection(sec: SectionMeta): boolean {
  if (isIntroSection(sec) || isConclusionSection(sec)) return false;
  return (
    sec.kind === "body" ||
    /^(?:body|evidence|analysis|argument|reason|point|counter)/i.test(sec.key) ||
    /^(?:body|evidence|analysis|argument|reason|point|counter)/i.test(sec.title)
  );
}

function isEvidenceCriterionName(name: string): boolean {
  return (
    /\b(evidence|support|development|analysis|research|sources?|examples?)\b/i.test(name) &&
    !isOrganizationCriterionName(name) &&
    !isMechanicsCriterionName(name)
  );
}

function isThesisCriterionName(name: string): boolean {
  return (
    /\b(thesis|claim|argument|stance|position)\b/i.test(name) &&
    !isEvidenceCriterionName(name) &&
    !isOrganizationCriterionName(name) &&
    !isMechanicsCriterionName(name)
  );
}

/**
 * #510: map a criterion to the sections it actually covers (e.g. Thesis -> Introduction, never Conclusion;
 * Evidence -> Body sections; Organization -> all paper sections), falling back to index mapping for
 * custom or single-section papers.
 */
export function sectionKeysForCriterionName(
  criterionName: string,
  criterionIndex: number,
  criterionCount: number,
  confirmedSections: SectionMeta[],
): string[] {
  const confirmedKeys = confirmedSections.map((s) => s.key);
  if (!confirmedKeys.length) return [];
  const normCrit = normalizeCriterionLine(criterionName);
  const direct = confirmedSections
    .filter(
      (s) =>
        normalizeCriterionLine(s.title) === normCrit || normalizeCriterionLine(s.key) === normCrit,
    )
    .map((s) => s.key);
  if (direct.length) return direct;
  if (isThesisCriterionName(criterionName)) {
    const intros = confirmedSections.filter(isIntroSection).map((s) => s.key);
    if (intros.length) return intros;
  }
  if (isEvidenceCriterionName(criterionName)) {
    const bodies = confirmedSections.filter(isBodySection).map((s) => s.key);
    if (bodies.length) return bodies;
  }
  if (isOrganizationCriterionName(criterionName)) {
    return [...confirmedKeys];
  }
  return sectionKeysForCriterion(criterionIndex, criterionCount, confirmedKeys);
}

const GAP_NOTE_WORDS =
  /\b(?:no|not|only|lack|lacks|lacking|missing|without|need|needs|weak|weaker|thin|unrelated|off-topic|short|brief|but|however|could|should|gap|unclear|vague|empty|incomplete|doesn't|does not|don't|do not|limited|hard to|choppy|abrupt|confusing|repetitive|more)\b/i;

const ORG_NOTE_WORDS =
  /\b(?:organization|structure|transition|transitions|flow|order|cohesi\w*|unrelated|off-topic|closing|conclusion|hook|introductory|context|restate|restates|paragraph|section|focus|choppy)\b/i;

const EXPLICIT_ORG_NOTE_WORDS =
  /\b(?:organization|structure|transition|transitions|flow|order|cohesi\w*|choppy)\b/i;

const EVIDENCE_NOTE_WORDS =
  /\b(?:evidence|support|supports|supporting|reasoning|source|sources|citation|citations|example|examples|study|data|quote|quotes)\b/i;

function isEvidenceOnlyNote(note: string): boolean {
  return EVIDENCE_NOTE_WORDS.test(note) && !ORG_NOTE_WORDS.test(note);
}

function organizationWorksLine(
  rows: PauGradeSectionResult[],
  keys: string[],
  missing: string,
): string {
  const keySet = new Set(keys);
  const linked = rows.filter((row) => keySet.has(row.sectionKey));
  const meeting = [...linked]
    .filter((row) => row.meetsBar && !isEvidenceOnlyNote(row.note))
    .sort((a, b) => b.scorePercent - a.scorePercent);
  for (const row of meeting) {
    const line = `${row.title} (${row.scorePercent}%): ${row.note.replace(/\s+/g, " ").trim()}`;
    if (!worksOverlapsMissing(line, missing)) return line.slice(0, 240);
  }
  if (rows.length === 0) {
    return "Your draft does not have written sections to organize yet.";
  }
  if (rows.length === 1) {
    const onlyTitle = rows[0]!.title.trim();
    const single = onlyTitle
      ? `Your draft is currently in one section (${onlyTitle}), giving you text on the page to organize.`
      : "Your draft is currently in one section, giving you text on the page to organize.";
    if (!worksOverlapsMissing(single, missing)) return single.slice(0, 240);
    return "Your draft has text on the page to organize into sections.".slice(0, 240);
  }
  const titles = linked.map((row) => row.title).filter(Boolean);
  const allTitles = rows.map((row) => row.title).filter(Boolean);
  const structural =
    titles.length >= 2
      ? `Your draft separates ideas across ${titles.join(", ")}, which gives readers landmarks.`
      : titles.length === 1 && allTitles.length >= 2
        ? `Your draft separates ideas across ${allTitles.join(", ")}, which gives readers landmarks.`
        : "Your draft uses separate sections so ideas are not piled into one block.";
  if (!worksOverlapsMissing(structural, missing)) return structural.slice(0, 240);
  return "Some paragraphs hold a clear main idea readers can follow.".slice(0, 240);
}

function ensureWorksDistinct(
  works: string,
  missing: string,
  fallback: string,
): string {
  if (!worksOverlapsMissing(works, missing)) return works;
  if (!worksOverlapsMissing(fallback, missing)) return fallback.slice(0, 240);
  return "You already have draft material that supports this criterion.".slice(0, 240);
}

export function isMechanicsCriterionName(name: string): boolean {
  return /\b(mechanics|grammar|conventions|spelling|punctuation)\b/i.test(name);
}

export function isOrganizationCriterionName(name: string): boolean {
  return /\b(organization|structure|flow|coherence|transitions?)\b/i.test(name);
}

function summarizeMissingForCriterion(input: {
  criterionName: string;
  rows: PauGradeSectionResult[];
  keys: string[];
  openTitles: string[];
  confirmedSections: SectionMeta[];
  scorePercent: number;
}): { text: string; sectionKey: string | null } {
  const keySet = new Set(input.keys);
  const thin = input.rows.filter((row) => keySet.has(row.sectionKey) && !row.meetsBar);
  if (thin.length) {
    const withHelp = thin.find((row) => row.helpOnly);
    if (withHelp?.helpOnly) {
      return { text: withHelp.helpOnly.slice(0, 240), sectionKey: withHelp.sectionKey };
    }
    if (isOrganizationCriterionName(input.criterionName)) {
      const secByKey = new Map(input.confirmedSections.map((s) => [s.key, s]));
      const nonEvidence = thin.filter((row) => !isEvidenceOnlyNote(row.note));
      const orgGap = nonEvidence.filter(
        (row) => ORG_NOTE_WORDS.test(row.note) && GAP_NOTE_WORDS.test(row.note),
      );
      if (orgGap.length) {
        const picked = [...orgGap].sort((a, b) => {
          const aExp = EXPLICIT_ORG_NOTE_WORDS.test(a.note) ? 0 : 1;
          const bExp = EXPLICIT_ORG_NOTE_WORDS.test(b.note) ? 0 : 1;
          if (aExp !== bExp) return aExp - bExp;
          const aSec = secByKey.get(a.sectionKey);
          const bSec = secByKey.get(b.sectionKey);
          const aConcl = aSec && isConclusionSection(aSec) ? 0 : 1;
          const bConcl = bSec && isConclusionSection(bSec) ? 0 : 1;
          if (aConcl !== bConcl) return aConcl - bConcl;
          return a.scorePercent - b.scorePercent;
        })[0]!;
        return {
          text: picked.note.replace(/\s+/g, " ").trim().slice(0, 240),
          sectionKey: picked.sectionKey,
        };
      }
      const anyGap = nonEvidence
        .filter((row) => GAP_NOTE_WORDS.test(row.note))
        .sort((a, b) => a.scorePercent - b.scorePercent);
      if (anyGap.length) {
        const picked = anyGap[0]!;
        return {
          text: picked.note.replace(/\s+/g, " ").trim().slice(0, 240),
          sectionKey: picked.sectionKey,
        };
      }
      if (input.openTitles.length) {
        return { text: `Still open: ${input.openTitles.join(", ")}.`.slice(0, 240), sectionKey: null };
      }
      if (input.scorePercent < 85) {
        return {
          text: "Strengthen transitions and paragraph flow across sections in your own words.",
          sectionKey: null,
        };
      }
      return { text: "", sectionKey: null };
    }
    const withGap = thin
      .filter((row) => GAP_NOTE_WORDS.test(row.note))
      .sort((a, b) => a.scorePercent - b.scorePercent);
    const chosen = withGap[0] ?? [...thin].sort((a, b) => a.scorePercent - b.scorePercent)[0]!;
    return {
      text: chosen.note.replace(/\s+/g, " ").trim().slice(0, 240),
      sectionKey: chosen.sectionKey,
    };
  }
  if (input.openTitles.length) {
    return { text: `Still open: ${input.openTitles.join(", ")}.`.slice(0, 240), sectionKey: null };
  }
  // #501: no section fell short, so there is no gap to report; the old canned line showed on criteria scored 100%.
  return { text: "", sectionKey: null };
}

function buildWorksAndMissing(input: {
  criterionName: string;
  sectionResults: PauGradeSectionResult[];
  keys: string[];
  allConfirmedKeys: string[];
  confirmedSections: SectionMeta[];
  openSectionTitles: string[];
  drafts?: Record<string, string | null | undefined>;
  sectionSentences?: Record<string, string[]>;
  scorePercent: number;
}): {
  works: string;
  missing: string;
  missingRaw: string;
  whereKeys: string[];
  sectionKeys: string[];
} {
  let missingRaw = "";
  let whereKeys = input.keys;
  let sectionKeys = input.keys;

  if (isMechanicsCriterionName(input.criterionName) && input.drafts) {
    const issue = mechanicsIssueFromDraftTexts(input.drafts, {
      scorePercent: input.scorePercent,
      sectionSentences: input.sectionSentences,
      sectionOrder: input.allConfirmedKeys,
    });
    missingRaw = issue.note;
    if (issue.sectionKey) {
      whereKeys = [issue.sectionKey];
      if (!sectionKeys.includes(issue.sectionKey)) {
        sectionKeys = [...sectionKeys, issue.sectionKey];
      }
    }
  } else {
    const miss = summarizeMissingForCriterion({
      criterionName: input.criterionName,
      rows: input.sectionResults,
      keys: input.keys,
      openTitles: input.openSectionTitles,
      confirmedSections: input.confirmedSections,
      scorePercent: input.scorePercent,
    });
    missingRaw = miss.text;
    if (miss.sectionKey) whereKeys = [miss.sectionKey];
  }

  let works =
    isMechanicsCriterionName(input.criterionName) && input.drafts
      ? mechanicsWorksFromDraftTexts(input.drafts, missingRaw, {
          sectionSentences: input.sectionSentences,
          sectionOrder: input.allConfirmedKeys,
        })
      : isOrganizationCriterionName(input.criterionName)
        ? organizationWorksLine(input.sectionResults, input.keys, missingRaw)
        : summarizeWorks(input.sectionResults, input.keys);
  const missing = criterionMissingAfterDedupe(works, missingRaw, input.scorePercent);
  works = ensureWorksDistinct(works, missing || missingRaw, summarizeWorks(input.sectionResults, input.keys));
  return { works, missing, missingRaw, whereKeys, sectionKeys };
}

function summarizeWhere(sectionTitles: { key: string; title: string }[], keys: string[]): string {
  const keySet = new Set(keys);
  const titles = sectionTitles.filter((row) => keySet.has(row.key)).map((row) => row.title);
  return titles.length ? titles.join(", ") : "Across your draft sections";
}

export function summarizeWhy(score: number, works: string, missing: string): string {
  if (score >= 85) return "The draft meets the bar for this criterion on what you wrote.";
  if (score >= 70) return "You are close; the gap is mostly about depth and clarity, not missing requirements.";
  if (missing.toLowerCase().includes("empty") || missing.toLowerCase().includes("open")) {
    return "The score reflects missing or thin text, not an invented rubric requirement.";
  }
  const worksSnippet = truncateCriterionSnippet(works, 80);
  return `The score fits what works (${worksSnippet}) versus what is still missing.`;
}

function lineHasBarOrCleanWording(text: string): boolean {
  return (
    /meets the bar/i.test(text) ||
    /read clean/i.test(text) ||
    /punctuated consistently/i.test(text)
  );
}

function sanitizeBiggestOpportunityCopy(criteria: PauGradeCriterionResult[]): PauGradeCriterionResult[] {
  return criteria.map((row) => {
    if (row.highlight !== "biggest_opportunity") return row;
    let { works, missing, why } = row;
    why = BIGGEST_OPPORTUNITY_WHY;
    if (lineHasBarOrCleanWording(missing)) {
      missing = isMechanicsCriterionName(row.name)
        ? MECHANICS_LOW_SCORE_NO_ISSUE_MESSAGE
        : "Focus here first — this is where you can pick up the most points on what you wrote.";
    }
    if (lineHasBarOrCleanWording(works)) {
      works = "You have usable draft material here; polishing this spot would move the score the most.";
    }
    return { ...row, works, missing, why };
  });
}

function assignHighlights(criteria: PauGradeCriterionResult[]): PauGradeCriterionResult[] {
  if (!criteria.length) return criteria;
  let strengthIdx = 0;
  let opportunityIdx = 0;
  let bestScore = -1;
  let worstGap = -1;
  criteria.forEach((row, index) => {
    if (row.scorePercent > bestScore) {
      bestScore = row.scorePercent;
      strengthIdx = index;
    }
    const gap = 100 - row.scorePercent;
    if (gap > worstGap) {
      worstGap = gap;
      opportunityIdx = index;
    }
  });
  return criteria.map((row, index) => ({
    ...row,
    highlight:
      index === strengthIdx && row.scorePercent >= 70
        ? ("strength" as PauGradeCriterionHighlight)
        : index === opportunityIdx && row.scorePercent < 90
          ? ("biggest_opportunity" as PauGradeCriterionHighlight)
          : undefined,
  }));
}

export type BuildCriterionInput = {
  requirements: AssignmentRequirements | null;
  sections: { key: string; title: string; kind?: string; status?: string | null }[];
  sectionResults: PauGradeSectionResult[];
  openSectionTitles: string[];
  /** When set, only rebuild these criterion names (incremental regrade). */
  criterionNamesToRescore?: string[];
  priorCriteria?: PauGradeCriterionResult[];
  drafts?: Record<string, string | null | undefined>;
  sectionSentences?: Record<string, string[]>;
};

export type CriterionBuildResult = {
  criteria: PauGradeCriterionResult[];
  totalPercent: number;
  basisScoringNote: string | null;
};

/**
 * #490: criteria when the sheet has no detailed rubric. The assignment's own structural parts (introduction, body
 * paragraphs, conclusion...) are used when it names at least two; otherwise the general writing criteria.
 */
function structuralCriteriaFromRequirements(requirements: AssignmentRequirements): { name: string; weight: number }[] {
  const parts = (requirements.structuralRequirements?.value ?? [])
    .map((x) => x.replace(/\s+/g, " ").trim())
    .filter((x) => x && !isWholePaperLabel(x));
  const unique = [...new Set(parts)];
  if (unique.length >= 2) return unique.map((name) => ({ name, weight: 1 }));
  return PAU_GENERAL_WRITING_CRITERION_DEFS.map((d) => ({ name: d.name, weight: d.weight }));
}

export function buildCriterionAssessment(input: BuildCriterionInput): CriterionBuildResult {
  const { basis } = gradingBasisFromRequirements(input.requirements);
  const confirmedSections = input.sections.filter((s) => (s.status ?? "confirmed") === "confirmed");
  const confirmedKeys = confirmedSections.map((s) => s.key);
  const sectionMeta = input.sections.map((s) => ({ key: s.key, title: s.title }));

  const rubricRows = input.requirements?.rubricCriteria?.value ?? [];
  const useRubricCriteria = basis === "rubric" && rubricRows.length >= 2;
  const namesToRescore = input.criterionNamesToRescore ? new Set(input.criterionNamesToRescore) : null;
  const priorByName = new Map((input.priorCriteria ?? []).map((row) => [row.name, row]));

  let built: PauGradeCriterionResult[] = [];

  if (useRubricCriteria) {
    const weights = normalizeRubricWeights(rubricRows.map((row) => row.weight));
    built = rubricRows.map((row, index) => {
      if (namesToRescore && !namesToRescore.has(row.name)) {
        const prior = priorByName.get(row.name);
        if (prior) return prior;
      }
      const keys = sectionKeysForCriterionName(row.name, index, rubricRows.length, confirmedSections);
      const scorePercent = averageScore(input.sectionResults, keys);
      const { works, missing, missingRaw, whereKeys, sectionKeys } = buildWorksAndMissing({
        criterionName: row.name,
        sectionResults: input.sectionResults,
        keys,
        allConfirmedKeys: confirmedKeys,
        confirmedSections,
        openSectionTitles: input.openSectionTitles,
        drafts: input.drafts,
        sectionSentences: input.sectionSentences,
        scorePercent,
      });
      return {
        name: row.name,
        weight: weights[index] ?? 1,
        scorePercent,
        works,
        missing,
        where: summarizeWhere(sectionMeta, whereKeys),
        why: summarizeWhy(scorePercent, works, missing || missingRaw),
        sectionKeys,
      };
    });
  } else if (input.requirements && !isAiCheckerGeneralGoalsRequirements(input.requirements)) {
    // #490: with no detailed rubric, grade on the general writing criteria instead of one generic "Assignment fit" row.
    const rows = structuralCriteriaFromRequirements(input.requirements);
    const weights = normalizeRubricWeights(rows.map((row) => row.weight));
    built = rows.map((row, index) => {
      if (namesToRescore && !namesToRescore.has(row.name)) {
        const prior = priorByName.get(row.name);
        if (prior) return prior;
      }
      const keys = sectionKeysForCriterionName(row.name, index, rows.length, confirmedSections);
      const scorePercent = averageScore(input.sectionResults, keys);
      const { works, missing, missingRaw, whereKeys, sectionKeys } = buildWorksAndMissing({
        criterionName: row.name,
        sectionResults: input.sectionResults,
        keys,
        allConfirmedKeys: confirmedKeys,
        confirmedSections,
        openSectionTitles: input.openSectionTitles,
        drafts: input.drafts,
        sectionSentences: input.sectionSentences,
        scorePercent,
      });
      return {
        name: row.name,
        weight: weights[index] ?? 1,
        scorePercent,
        works,
        missing,
        where: summarizeWhere(sectionMeta, whereKeys),
        why: summarizeWhy(scorePercent, works, missing || missingRaw),
        sectionKeys,
      };
    });
  } else if (isAiCheckerGeneralGoalsRequirements(input.requirements)) {
    const defs = [...PAU_GENERAL_WRITING_CRITERION_DEFS];
    built = defs.map((def, index) => {
      if (namesToRescore && !namesToRescore.has(def.name)) {
        const prior = priorByName.get(def.name);
        if (prior) return prior;
      }
      const keys = sectionKeysForCriterionName(def.name, index, defs.length, confirmedSections);
      const scorePercent = averageScore(input.sectionResults, keys);
      const { works, missing, missingRaw, whereKeys, sectionKeys } = buildWorksAndMissing({
        criterionName: def.name,
        sectionResults: input.sectionResults,
        keys,
        allConfirmedKeys: confirmedKeys,
        confirmedSections,
        openSectionTitles: input.openSectionTitles,
        drafts: input.drafts,
        sectionSentences: input.sectionSentences,
        scorePercent,
      });
      return {
        name: def.name,
        weight: def.weight,
        scorePercent,
        works,
        missing,
        where: summarizeWhere(sectionMeta, whereKeys),
        why: summarizeWhy(scorePercent, works, missing || missingRaw),
        sectionKeys,
      };
    });
  } else {
    const goalName = "Assignment fit";
    if (!namesToRescore || namesToRescore.has(goalName) || !priorByName.has(goalName)) {
      const scorePercent = averageScore(input.sectionResults, confirmedKeys);
      const { works, missing, missingRaw, whereKeys, sectionKeys } = buildWorksAndMissing({
        criterionName: goalName,
        sectionResults: input.sectionResults,
        keys: confirmedKeys,
        allConfirmedKeys: confirmedKeys,
        confirmedSections,
        openSectionTitles: input.openSectionTitles,
        drafts: input.drafts,
        sectionSentences: input.sectionSentences,
        scorePercent,
      });
      built = [
        {
          name: goalName,
          weight: 1,
          scorePercent,
          works,
          missing,
          where: summarizeWhere(sectionMeta, whereKeys),
          why: summarizeWhy(scorePercent, works, missing || missingRaw),
          sectionKeys: [...sectionKeys],
        },
      ];
    } else {
      built = [priorByName.get(goalName)!];
    }
  }

  const criteria = sanitizeBiggestOpportunityCopy(assignHighlights(built));
  const totalPercent = weightedTotalPercent(
    criteria.map((row) => ({ scorePercent: row.scorePercent, weight: row.weight })),
  );
  const basisScoringNote =
    useRubricCriteria || isAiCheckerGeneralGoalsRequirements(input.requirements)
      ? null
      : PAU_GRADE_UNDETAILED_RUBRIC_NOTE;
  return { criteria, totalPercent, basisScoringNote };
}

/** Criterion names that touch any of the changed section keys. */
export function criterionNamesAffectedBySections(
  criteria: PauGradeCriterionResult[] | undefined,
  changedSectionKeys: string[],
): string[] {
  if (!criteria?.length || !changedSectionKeys.length) return [];
  const changed = new Set(changedSectionKeys);
  return criteria
    .filter((row) => row.sectionKeys.some((key) => changed.has(key)))
    .map((row) => row.name);
}