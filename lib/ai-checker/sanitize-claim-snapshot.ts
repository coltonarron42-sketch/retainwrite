import {
  AI_CHECKER_SNAPSHOT_MAX_CRITERIA,
  AI_CHECKER_SNAPSHOT_MAX_SECTIONS,
} from "@/lib/ai-checker/limits";
import type {
  PauGradeCriterionResult,
  PauGradeSectionResult,
  PauGradeSnapshot,
} from "@/lib/pau-grade/types";

const MAX_SNAPSHOT_STRING = 4_000;

function clampPercent(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return Math.min(100, Math.max(0, Math.round(n)));
}

function clipString(value: unknown, max = MAX_SNAPSHOT_STRING): string {
  if (typeof value !== "string") return "";
  return value.slice(0, max);
}

function sanitizeSection(row: Record<string, unknown>): PauGradeSectionResult | null {
  const sectionKey = clipString(row.sectionKey, 120);
  const title = clipString(row.title, 200);
  if (!sectionKey || !title) return null;
  return {
    sectionKey,
    title,
    scorePercent: clampPercent(row.scorePercent),
    note: clipString(row.note),
    meetsBar: Boolean(row.meetsBar),
  };
}

function sanitizeCriterion(row: Record<string, unknown>): PauGradeCriterionResult | null {
  const name = clipString(row.name, 200);
  if (!name) return null;
  const sectionKeys = Array.isArray(row.sectionKeys)
    ? row.sectionKeys.map((key) => clipString(key, 120)).filter(Boolean).slice(0, 20)
    : [];
  return {
    name,
    weight: clampPercent(row.weight),
    scorePercent: clampPercent(row.scorePercent),
    works: clipString(row.works),
    missing: clipString(row.missing),
    where: clipString(row.where, 500),
    why: clipString(row.why),
    highlight:
      row.highlight === "strength" || row.highlight === "biggest_opportunity" ? row.highlight : undefined,
    sectionKeys,
  };
}

/** Bounds and tags a client-supplied grade snapshot before persisting on claim. */
export function sanitizeAiCheckerClaimSnapshot(raw: PauGradeSnapshot): PauGradeSnapshot {
  const sections = (Array.isArray(raw.sections) ? raw.sections : [])
    .slice(0, AI_CHECKER_SNAPSHOT_MAX_SECTIONS)
    .map((row) => sanitizeSection(row as Record<string, unknown>))
    .filter((row): row is PauGradeSectionResult => row !== null);
  const criteria = (Array.isArray(raw.criteria) ? raw.criteria : [])
    .slice(0, AI_CHECKER_SNAPSHOT_MAX_CRITERIA)
    .map((row) => sanitizeCriterion(row as Record<string, unknown>))
    .filter((row): row is PauGradeCriterionResult => row !== null);

  return {
    v: 1,
    at: typeof raw.at === "number" && Number.isFinite(raw.at) ? raw.at : Date.now(),
    totalPercent: clampPercent(raw.totalPercent),
    reasoning: clipString(raw.reasoning),
    basis: raw.basis === "student_goals" ? "student_goals" : "rubric",
    sections,
    criteria: criteria.length ? criteria : undefined,
    letterGrade: raw.letterGrade ? clipString(raw.letterGrade, 8) : undefined,
    basisScoringNote: raw.basisScoringNote ? clipString(raw.basisScoringNote, 500) : undefined,
    gradeSource: raw.gradeSource === "heuristic" ? "heuristic" : raw.gradeSource === "model" ? "model" : undefined,
    fallbackReason: raw.fallbackReason ? clipString(raw.fallbackReason, 500) : undefined,
    snapshotSource: "ai_checker",
  };
}

export function pauGradeShouldFullRegradeAfterAiCheckerClaim(prior: PauGradeSnapshot | null): boolean {
  return prior?.snapshotSource === "ai_checker";
}