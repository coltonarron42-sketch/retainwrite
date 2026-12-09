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

export type PauGradeBasis = "rubric" | "student_goals";

export type PauGradeGradeSource = "model" | "heuristic";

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
  /** Set when gradeSource is heuristic. */
  fallbackReason?: string;
  /** Logic version; older snapshots trigger a full re-grade. */
};

export type PauGradeHistory = {
  v: 1;
  snapshots: PauGradeSnapshot[];
};