// SOP: coaching only, never generate submission text

export const PAU_GRADE_HISTORY_KEY = "server:pau_grade_history";

export type PauGradeImprovementHint = {
  structureNote: string;
  leadIn: string | null;
  exampleSentence: string;
  exampleProtected: boolean;
};

export type PauGradeSectionResult = {
  sectionKey: string;
  title: string;
  scorePercent: number;
  note: string;
  meetsBar: boolean;
  improvementHint?: PauGradeImprovementHint;
  /** Non-writing help when the section is missing or thin. */
  helpOnly?: string;
};

export type PauGradeCriterionHighlight = "strength" | "biggest_opportunity";

export type PauGradeCriterionResult = {
  name: string;
  weight: number;
  scorePercent: number;
  works: string;
  missing: string;
  where: string;
  why: string;
  highlight?: PauGradeCriterionHighlight;
  /** Section keys used to score this criterion (for incremental regrade). */
  sectionKeys: string[];
};

export type PauGradeBasis = "rubric" | "student_goals";

export type PauGradeGradeSource = "model" | "heuristic";

/** Where the grade snapshot originated (claim flow stamps ai_checker). */
export type PauGradeSnapshotSource = "ai_checker" | "in_app";

export type PauGradeCitationAudit = {
  status: "nothing_to_check" | "ok" | "issues";
  notes: string[];
  orphanedInText: string[];
  uncitedBibliography: string[];
  cannotCheckBibliography: string[];
};

export type PauGradeSnapshot = {
  v: 1;
  at: number;
  totalPercent: number;
  reasoning: string;
  basis: PauGradeBasis;
  sections: PauGradeSectionResult[];
  citationAudit?: PauGradeCitationAudit;
  /** Per-section fingerprint of saved student text at grade time. */
  sectionHashes?: Record<string, string>;
  /** Server-only: student text graded per section (not sent to the client). */
  sectionTexts?: Record<string, string>;
  gradeSource?: PauGradeGradeSource;
  snapshotSource?: PauGradeSnapshotSource;
  /** Set when gradeSource is heuristic. */
  fallbackReason?: string;
  /** Logic version; older snapshots trigger a full re-grade. */
  /** Rubric-order criterion breakdown for the in-chat report card. */
  criteria?: PauGradeCriterionResult[];
  /** Set only when the assignment text includes a letter scale. */
  letterGrade?: string;
  /** One-line note when the rubric was not detailed enough for per-criterion scoring. */
  basisScoringNote?: string;
  /** Confirmed sections missing student text or not yet confirmed. */
  openSectionTitles?: string[];
};

export type PauGradeHistory = {
  v: 1;
  snapshots: PauGradeSnapshot[];
};