// SOP: coaching only, never generate submission text

export const FLOW_CHECKS_PROGRESS_KEY = "flow_checks";
export const FLOW_CHECKS_ANALYSIS_KEY = "server:flow_checks_analysis";

export const PAU_GRADE_SCREEN = "pau_grade";

export type FlowFlagType =
  | "transition"
  | "thesis_support"
  | "repeated_idea"
  | "choppy_order"
  | "logic_fit";

export type FlowFlag = {
  id: string;
  type: FlowFlagType;
  sectionKey: string;
  sentenceIndex: number;
  reason: string;
  /** Transition suggestion only. Never a replacement sentence for the student. */
  transitionHint?: string;
  /** Short coaching example framing, not paste-ready prose. */
  conceptExample?: string;
};

export type FlowAnalysis = {
  v: 1;
  flags: FlowFlag[];
  at: number;
};

export type FlagResolution = "fixed" | "skipped";

export type FlowChecksProgress = {
  v: 1;
  resolved: Record<string, FlagResolution>;
  reviewSeen?: boolean;
  finalPassDone?: boolean;
};

export type LocatedSentence = {
  globalIndex: number;
  sectionKey: string;
  sectionTitle: string;
  sectionKind: string;
  sentenceIndex: number;
  text: string;
};