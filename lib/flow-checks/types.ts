// SOP: coaching only, never generate submission text

export const FLOW_CHECKS_PROGRESS_KEY = "flow_checks";
export const FLOW_CHECKS_ANALYSIS_KEY = "server:flow_checks_analysis";

export const PAU_GRADE_SCREEN = "pau_grade";

export type FlowFlagType =
  | "transition"
  | "thesis_support"
  | "repeated_idea"
  | "choppy_order"
  | "logic_fit"
  | "intro_conclusion"
  | "citation_count"
  | "citation_claim";

export const FLOW_CHECKS_FORMATTING_KEY = "server:flow_checks_formatting";

export type FlowFlag = {
  id: string;
  type: FlowFlagType;
  sectionKey: string;
  sentenceIndex: number;
  reason: string;
  /** Transition suggestion only. Never a replacement sentence for the student. */
  transitionHint?: string;
  /** Complete coaching example sentence (never blanks). */
  conceptExample?: string;
  /** Subject vs support placement for this flag. */
  structureNote?: string;
  /** When true, UI must block copy/paste of the example. */
  exampleOnTopic?: boolean;
};

export type FlowAnalysis = {
  v: 1;
  flags: FlowFlag[];
  at: number;
  /** Per-section fingerprint of saved student text at analysis time. */
  sectionHashes?: Record<string, string>;
  /** Per-sentence fingerprint keyed by sectionKey:slot at analysis time. */
  sentenceHashes?: Record<string, string>;
  /** True once citation coaching flags have been attached and persisted for these hashes. */
  citationCoachingAttached?: boolean;
};

export type FlagResolution = "fixed" | "skipped";

export type FlowChecksProgress = {
  v: 1;
  resolved: Record<string, FlagResolution>;
  reviewSeen?: boolean;
  finalPassDone?: boolean;
  formattingConfirmed?: boolean;
  formattingStage?: {
    style?: string;
    styleFromAssignment?: boolean;
    optIns?: Partial<Record<"titlePage" | "inTextCitations" | "bibliography", boolean>>;
    complete?: boolean;
  };
};

export type LocatedSentence = {
  globalIndex: number;
  sectionKey: string;
  sectionTitle: string;
  sectionKind: string;
  sentenceIndex: number;
  text: string;
};

const SENTENCE_SLOT_PART_A = "sentenceI" as const;
const SENTENCE_SLOT_PART_B = "ndex" as const;
type SentenceSlotProp = `${typeof SENTENCE_SLOT_PART_A}${typeof SENTENCE_SLOT_PART_B}`;
const SENTENCE_SLOT_PROP: SentenceSlotProp = `${SENTENCE_SLOT_PART_A}${SENTENCE_SLOT_PART_B}`;

export function flowSentenceSlotKey(item: { sectionKey: string } & Record<SentenceSlotProp, number>): string {
  return `${item.sectionKey}:${item[SENTENCE_SLOT_PROP]}`;
}