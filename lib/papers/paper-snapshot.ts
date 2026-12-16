/**
 * Canonical PaperSnapshot contract.
 * Every feature will read the student's paper from this one snapshot.
 * Owner decisions and principles: docs/paper-snapshot-principles.md
 */

import type { AssignmentRequirements } from "@/lib/assignment/schema";

/**
 * Load status for paper content, assignment, Flow Check, or grade:
 * - "ok": loaded with content.
 * - "empty": loaded, the student has no content there yet (e.g. sections exist but are blank).
 * - "not_started": loaded, nothing exists yet (no Skeleton and no legacy content).
 * - "unavailable": could not be read, or history cannot be established.
 *   Unavailable is never presented as empty and never replaced by legacy content.
 */
export type SnapshotLoadStatus = "ok" | "empty" | "not_started" | "unavailable";

/**
 * Whether an assessment result matches the current academic inputs:
 * - "current": evaluatedFingerprint matches the current source.contentHash.
 * - "outdated": evaluatedFingerprint differs from the current source.contentHash.
 * - "unknown": the result has no evaluatedFingerprint (or current contentHash is unavailable).
 */
export type SnapshotValidity = "current" | "outdated" | "unknown";

/**
 * Earlier Skeleton versions are not part of the snapshot; they stay available
 * through the existing revision service (shared_document:revisions).
 */
export type PaperSnapshot = {
  /** Contract shape version. Bump only when this type changes. */
  contractVersion: 2;

  paperId: string;
  userId: string;

  /** Load status for the paper content. */
  status: SnapshotLoadStatus;

  /** Where the paper content came from. */
  source: {
    /**
     * An unreadable Skeleton is reported as "unavailable", never presented as legacy content.
     * Transitional: "legacy_fallback" is used only until legacy papers are migrated to Skeletons
     * through a controlled, verified migration; never a side effect of a read.
     */
    kind: "skeleton" | "legacy_fallback" | "unavailable";
    /** shared_document.version. 0 when built from the legacy fallback. */
    docVersion: number;
    /** shared_document.updatedAt, or the newest legacy row time for a fallback. */
    updatedAt: string;
    updatedBy: "student" | "pau" | "legacy";
    /**
     * Documented academic-input fingerprint of assessment-relevant inputs only:
     * the student's paper text, assignment requirements, rubric, and sources actually
     * used or cited in the paper. Conversation, brainstorming notes and unused research
     * materials do not change it.
     *
     * Recipe (reusing the section-text-hash approach in lib/papers/section-text-hash.ts,
     * sha256 of NFKC-normalized text, first 16 hex chars):
     * 1. For each section in Skeleton order, hash the section's student sentences joined
     *    in order with a single space.
     * 2. Combine, in this order: the list of "sectionId:sectionHash" pairs, the assignment
     *    requirements, the rubric, and the sources actually used or cited (each part
     *    JSON-encoded with stable key order).
     * 3. Hash the combined string the same way (sha256 of NFKC-normalized text, first 16 hex chars).
     *
     * Null when content is unavailable.
     */
    contentHash: string | null;
  };

  /** The Skeleton title only; no fallback to papers.title (except a verified migration or recovery, decided separately). */
  title: string | null;

  /** Ordered as the student sees them in the Skeleton. */
  sections: SnapshotSection[];

  // No derived thesis; Pau reads the student's argument from the paper itself.
  // Thesis capability is deferred; there are no thesis locks or confirmations.

  assignment: SnapshotAssignment;

  /** Still one conversation across typed, voice and dictation. */
  conversation: {
    turns: Array<{
      id: string;
      who: "student" | "pau";
      text: string;
      at: string | null;
      sectionKey: string | null;
      flagId: string | null;
      /** "unknown" for older turns with no recorded channel. */
      channel: "typed" | "voice" | "dictation" | "unknown";
    }>;
  };

  /** Always present; its status says whether Flow Check ran, has not started, or could not be read. */
  flow: SnapshotFlow;
  /** Always present; its status says whether a grade exists, has not started, or could not be read. */
  grade: SnapshotGrade;

  counts: {
    sentences: number;
    openNotes: number;
    emptySectionIds: string[];
  };

  /**
   * Transitional: legacy data kept only for verified fallback papers and never mixed into a
   * Skeleton paper. Used only until legacy papers are migrated to Skeletons through a
   * controlled, verified migration; never a side effect of a read.
   */
  legacy: {
    usedFallback: boolean;
    hasLoopSession: boolean;
    legacyDraftSectionIds: string[];
  };
};

export type SnapshotSection = {
  id: string;
  title: string;
  role: "intro" | "body" | "conclusion" | string;
  order: number;
  status: string;
  /** One entry per saved student sentence, from sectionStudentSentences. Never joined and re-split. */
  sentences: Array<{
    /**
     * Stable sentence id. No temporary ids are invented; a sentence with a null id stays readable,
     * but sentence-specific actions (e.g. replace this sentence, attach a flag) must not target it.
     */
    id: string | null;
    text: string;
    order: number;
    sourceIdeaIds: string[];
    /** The student authors all writing in the paper. */
    authoredBy: "student";
    /** Which app component saved the sentence, separate from who authored it. Full provenance is deferred. */
    recordedVia?: "skeleton_editor" | "capture" | "flow_check_fix" | "ai_check_claim" | "legacy" | null;
  }>;
  notes: Array<{
    id: string;
    text: string;
    addressed: boolean;
    /** Optional; older notes without a stored tone stay unspecified, no meaning is invented for them. */
    tone?: "idea" | "direction";
  }>;
  /** Hash of this section's student text, for per-section change detection. */
  textHash: string;
};

export type SnapshotAssignment = {
  /** Load status for the assignment data. */
  status: SnapshotLoadStatus;
  rawText: string | null;
  requirements: AssignmentRequirements | null; // includes rubricCriteria, formattingRules, citationStyle, length, dueDate
  rubric: Array<{ name: string; weight?: number; notes?: string }>;
  /** Sources the student was given or entered. */
  providedSources: Array<{ title?: string; author?: string; year?: string; url?: string; notes?: string }>;
  requiredSources: { countMin?: number; countMax?: number; types?: string; scholarlyRequired?: boolean } | null;
  files: Array<{ filename: string; mime: string | null }>;
  /** Course readings uploaded or pasted, from paper_context. */
  readings: Array<{ title: string; text: string; url?: string }>;
};

export type SnapshotFlow = {
  /** Load status for Flow Check state. */
  status: SnapshotLoadStatus;
  ran: boolean;
  at: number | null;
  /** Fingerprint of the academic inputs the analysis actually evaluated; null for historical results. */
  evaluatedFingerprint: string | null;
  /** Compare evaluatedFingerprint with the current source.contentHash; "unknown" when the result has no fingerprint. */
  validity: SnapshotValidity;
  /**
   * A flag without a reliable sentence id never attaches to current writing; Pau judges whether
   * the concern still applies. A matching sentence ID alone is insufficient to establish that a
   * historical flag applies to current writing. Automatic attachment requires both the stable
   * sentence id and the analyzed content to match (analyzedSentenceHash vs the current sentence's
   * hash). When either cannot be verified, the flag remains historical context available to Pau
   * for independent judgment.
   */
  flags: Array<{
    id: string;
    type: string;
    sectionId: string;
    /** Stable sentence id when reliable; null otherwise. */
    sentenceId: string | null;
    /** Fingerprint of the sentence text the flag analyzed (section-text-hash approach); null for historical flags. */
    analyzedSentenceHash: string | null;
    /** Historical only; never used to attach a flag to current writing. */
    sentenceIndex: number;
    reason: string;
    resolution: "open" | "fixed" | "skipped";
  }>;
  totals: { flags: number; fixed: number; skipped: number; open: number };
  formatting: { done: boolean; confirmed: boolean } | null;
};

export type SnapshotGrade = {
  /** Load status for grade state. */
  status: SnapshotLoadStatus;
  latest: {
    at: number;
    totalPercent: number;
    letterGrade?: string;
    criteria: unknown[];
    citationAudit?: unknown;
    /** Fingerprint of the academic inputs the grade actually evaluated; null for historical results. */
    evaluatedFingerprint: string | null;
    sectionHashes: Record<string, string> | null;
    /** Compare evaluatedFingerprint with the current source.contentHash; "unknown" when the result has no fingerprint. */
    validity: SnapshotValidity;
  } | null;
  historyCount: number;
};
