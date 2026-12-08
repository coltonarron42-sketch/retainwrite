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

export type PauGradeSnapshot = {
  v: 1;
  at: number;
  totalPercent: number;
  reasoning: string;
  basis: PauGradeBasis;
  sections: PauGradeSectionResult[];
  /** Per-section fingerprint of saved student text at grade time. */
  sectionHashes?: Record<string, string>;
  gradeSource?: PauGradeGradeSource;
  /** Set when gradeSource is heuristic. */
  fallbackReason?: string;
  /** Logic version; older snapshots trigger a full re-grade. */
  graderVersion?: number;
};

export type PauGradeHistory = {
  v: 1;
  snapshots: PauGradeSnapshot[];
};