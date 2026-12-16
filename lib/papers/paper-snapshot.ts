/**
 * Canonical PaperSnapshot contract.
 * Every feature will read the student's paper from this one snapshot.
 * Owner decisions and principles: docs/paper-snapshot-principles.md
 */

import type { AssignmentRequirements } from "@/lib/assignment/schema";

/** Shared canonical PaperSnapshot contract version. Bump only when PaperSnapshot changes. */
export const PAPER_SNAPSHOT_CONTRACT_VERSION = 6 as const;

/**
 * Load status for paper content, Flow Check, or grade:
 * - "ok": loaded with content.
 * - "empty": loaded, the student has no content there yet (e.g. sections exist but are blank).
 * - "not_started": loaded, nothing exists yet (e.g. a genuinely unstarted paper with no Skeleton
 *   and no legacy content, or an assessment that has never run).
 * - "unavailable": could not be read, or history cannot be established.
 *   Unavailable is never presented as empty or not_started, and never replaced by legacy content.
 *
 * Kept unchanged for top-level paper content and assessments (Flow Check, grade);
 * "partial" is scoped strictly to components that support partial availability
 * (see SnapshotPartialLoadStatus and SnapshotLegacyStatus).
 *
 * For Flow Check and grade status combinations, see the Assessment state table in
 * docs/paper-snapshot-principles.md.
 */
export type SnapshotLoadStatus = "ok" | "empty" | "not_started" | "unavailable";

/**
 * Load status for components that support partial availability (assignment, assignment components,
 * and conversation):
 * - "partial": reliable data exists alongside retrieval failures or excluded malformed entries.
 *   Never presented as complete ("ok") or confirmed empty ("empty").
 * - All other values match SnapshotLoadStatus.
 */
export type SnapshotPartialLoadStatus = SnapshotLoadStatus | "partial";

/**
 * Load status for the transitional legacy block:
 * - "not_applicable": paper has a Skeleton (or Skeleton revision history), so legacy academic data
 *   does not apply and is never mixed into the academic snapshot.
 * - "partial": verified fallback paper where part of the legacy metadata is readable and another
 *   part could not be retrieved.
 * - All other values match SnapshotLoadStatus.
 */
export type SnapshotLegacyStatus = SnapshotPartialLoadStatus | "not_applicable";

/**
 * Assessment validity describes whether the academic inputs match those evaluated. It does not
 * guarantee that every detail of the assessment is available or complete.
 *
 * Whether an assessment result matches the current academic inputs:
 * - "current": both evaluatedFingerprint and source.contentHash are non-null and equal.
 * - "outdated": both evaluatedFingerprint and source.contentHash are non-null and differ.
 * - "unknown": evaluatedFingerprint is null, OR the current source.contentHash is null,
 *   OR the assessment's status is not "ok". Two null fingerprints never establish validity
 *   (never "current").
 */
export type SnapshotValidity = "current" | "outdated" | "unknown";

/**
 * Earlier Skeleton versions are not part of the snapshot; they stay available
 * through the existing revision service (shared_document:revisions).
 */
export type PaperSnapshot = {
  /** Contract shape version (v6 is current). Bump only when this type changes. */
  contractVersion: typeof PAPER_SNAPSHOT_CONTRACT_VERSION;

  paperId: string;
  userId: string;

  /** Load status for the paper content ("not_started" covers a genuinely unstarted paper with no Skeleton and no legacy content). */
  status: SnapshotLoadStatus;

  /** Where the paper content came from. */
  source: {
    /**
     * - "skeleton": loaded from the paper's Skeleton.
     * - "legacy_fallback": transitional; used only for verified legacy papers (legacy content rows
     *   AND provably never had a Skeleton row) until legacy papers are migrated to Skeletons through
     *   a controlled, verified migration; never a side effect of a read.
     * - "not_started": a genuinely unstarted paper (no Skeleton and no legacy content).
     * - "unavailable": an unreadable Skeleton or unknown history, never presented as legacy content.
     */
    kind: "skeleton" | "legacy_fallback" | "not_started" | "unavailable";
    /**
     * shared_document.version when available; null when unknown.
     * Never fabricated (for example, a fallback or unstarted paper has no Skeleton version,
     * so docVersion is null, not 0).
     */
    docVersion: number | null;
    /**
     * shared_document.updatedAt, or the newest legacy row time for a verified fallback;
     * null when unknown. Never fabricated.
     */
    updatedAt: string | null;
    /** Who last updated the source; null when unknown. Never fabricated. */
    updatedBy: "student" | "pau" | "legacy" | null;
    /**
     * Documented academic-input fingerprint of assessment-relevant inputs only:
     * the paper title (Skeleton title only), each section's heading (title) and student sentences,
     * the assignment requirements, the rubric, and the sources actually used or cited in the paper.
     * A change to the paper title or a section heading changes the fingerprint and so can change validity.
     * Conversation, brainstorming notes, and unused research materials stay excluded.
     *
     * Recipe (reusing the section-text-hash approach in lib/papers/section-text-hash.ts,
     * sha256 of NFKC-normalized text, first 16 hex chars):
     * 1. For each section in Skeleton order, build a section entry from the section heading (title)
     *    and the section's student sentences joined in order with a single space; hash that entry.
     * 2. Combine, in this order: the paper title (Skeleton title only), the list of
     *    "sectionId:sectionHash" entries, the assignment requirements, the rubric, and the sources
     *    actually used or cited (each part JSON-encoded with stable key order).
     * 3. Hash the combined string with the section-text-hash approach
     *    (sha256 of NFKC-normalized text, first 16 hex chars).
     *
     * Completeness:
     * - Null when any assessment-relevant input cannot be reliably established: the assignment
     *   requirements, the rubric, the paper content, or the relevant source information.
     * - Confirmed absence of an input (for example, the assignment has no rubric) is distinct from
     *   failed retrieval: confirmed absence is hashed as an explicit empty value, whereas failed
     *   retrieval makes contentHash null.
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

  /**
   * Still one continuous conversation across typed, voice and dictation.
   * An inaccessible conversation ("unavailable") must never be mistaken for a new one ("not_started" or "empty").
   */
  conversation: SnapshotConversation;

  /** Always present; its status says whether Flow Check ran, has not started, or could not be read. */
  flow: SnapshotFlow;
  /** Always present; its status says whether a grade exists, has not started, or could not be read. */
  grade: SnapshotGrade;

  /**
   * Unavailable information must never read as a confirmed zero.
   * For each field, null means unavailable / cannot be established; 0 or [] means confirmed absence.
   */
  counts: {
    /** Total saved student sentences. null = cannot be established; 0 = confirmed no sentences. */
    sentences: number | null;
    /** Open (unaddressed) notes. null = cannot be established; 0 = confirmed no open notes. */
    openNotes: number | null;
    /** IDs of sections with no student sentences. null = cannot be established; [] = confirmed no empty sections. */
    emptySectionIds: string[] | null;
  };

  /**
   * Transitional: legacy academic metadata kept only for verified fallback papers and never mixed
   * into a Skeleton paper. Skeleton papers report status "not_applicable" with null legacy fields.
   * Used only until legacy papers are migrated to Skeletons through a controlled, verified
   * migration; never a side effect of a read.
   */
  legacy: SnapshotLegacy;
};

export type SnapshotSection = {
  id: string;
  /**
   * Section heading as stored. An explicitly stored blank heading ("") stays "" and is
   * distinct from a missing heading (null).
   */
  title: string | null;
  /** Section role as stored; null when absent or not a string. */
  role: ("intro" | "body" | "conclusion" | string) | null;
  order: number;
  /** Section status as stored; null when absent or not a string. */
  status: string | null;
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
    /**
     * Stable note id when reliable; null otherwise. No temporary ids are invented; a note with a
     * null id stays readable, but operations requiring persistent identity must not target it.
     */
    id: string | null;
    text: string;
    addressed: boolean;
    /** Optional; older notes without a stored tone stay unspecified, no meaning is invented for them. */
    tone?: "idea" | "direction";
  }>;
  /** Hash of this section's student text, for per-section change detection. */
  textHash: string;
};

export type SnapshotAssignmentComponentName =
  | "rawText"
  | "requirements"
  | "rubric"
  | "providedSources"
  | "requiredSources"
  | "files"
  | "readings";

export type SnapshotAssignmentLimitationReason = "query_failed" | "malformed";

export type SnapshotAssignmentLimitation = {
  component: SnapshotAssignmentComponentName;
  reason: SnapshotAssignmentLimitationReason;
  /** Count of malformed entries excluded when reliably measurable (e.g. files or readings). */
  excludedCount?: number;
};

export type SnapshotAssignment = {
  /**
   * Load status for the assignment data:
   * - "partial": reliable assignment data exists alongside retrieval failures or malformed entries.
   */
  status: SnapshotPartialLoadStatus;
  rawText: string | null;
  requirements: AssignmentRequirements | null; // includes rubricCriteria, formattingRules, citationStyle, length, dueDate
  rubric: Array<{ name: string; weight?: number; notes?: string }>;
  /** Sources the student was given or entered. */
  providedSources: Array<{ title?: string; author?: string; year?: string; url?: string; notes?: string }>;
  requiredSources: {
    countMin?: number;
    countMax?: number;
    types?: string;
    scholarlyRequired?: boolean;
    notes?: string;
  } | null;
  files: Array<{ filename: string; mime: string | null }>;
  /** Course readings uploaded or pasted, from paper_context. */
  readings: Array<{ title: string; text: string; url?: string }>;
  /** Per-component availability status so readable parts stay usable when another part fails. */
  components: Record<SnapshotAssignmentComponentName, SnapshotPartialLoadStatus>;
  /** Explicit limitation records naming unavailable or partially recovered components and reasons. */
  limitations: SnapshotAssignmentLimitation[];
};

export type SnapshotConversationLimitationReason = "query_failed" | "malformed";

export type SnapshotConversationLimitation = {
  reason: SnapshotConversationLimitationReason;
  /** Count of malformed turns excluded when reliably measurable. */
  excludedCount?: number;
};

export type SnapshotConversationTurn = {
  /**
   * Stable turn id when reliable; null otherwise. No temporary ids are invented;
   * a turn with a null id stays readable, but operations requiring reliable persistent
   * identity must not target it.
   */
  id: string | null;
  who: "student" | "pau";
  text: string;
  at: string | null;
  sectionKey: string | null;
  flagId: string | null;
  /**
   * "unknown" for older turns with no recorded channel or historically unreliable "typed" values.
   * Explicitly stored "voice" and "dictation" values are trusted.
   */
  channel: "typed" | "voice" | "dictation" | "unknown";
};

export type SnapshotConversation = {
  /**
   * Load status for the conversation history:
   * - "partial": valid turns were recovered in sequence while malformed entries were excluded.
   *   Never presented as "ok" or confirmed "empty".
   */
  status: SnapshotPartialLoadStatus;
  turns: SnapshotConversationTurn[];
  /**
   * Count of malformed turn entries excluded when reliably measurable.
   * 0 = confirmed no malformed entries excluded; null = not reliably measurable
   * (e.g. query failure or unreadable envelope).
   */
  excludedMalformedCount: number | null;
  /** Explicit limitation records when conversation retrieval is incomplete or unavailable. */
  limitations: SnapshotConversationLimitation[];
};

export type SnapshotLegacy = {
  /**
   * Availability status for transitional legacy metadata:
   * - "not_applicable": Skeleton paper (or Skeleton revision history); legacy never supplements it.
   * - "ok": verified fallback paper with all legacy metadata loaded.
   * - "partial": verified fallback paper with partial legacy metadata loaded.
   * - "not_started": genuinely unstarted paper confirmed to have no legacy content.
   * - "unavailable": history cannot be established or unverified legacy paper.
   */
  status: SnapshotLegacyStatus;
  usedFallback: boolean;
  /** Whether a legacy loop_session row exists for a verified fallback paper; null when not applicable or unavailable. */
  hasLoopSession: boolean | null;
  /** Legacy draft section ids for a verified fallback paper; null when not applicable or unavailable. */
  legacyDraftSectionIds: string[] | null;
};

/**
 * Flow Check state. See the Assessment state table in docs/paper-snapshot-principles.md
 * for all state representations and consistency rules:
 * - Completed, zero flags: status "ok", ran true, totals.flags 0 (confirmed), validity "current" | "outdated" | "unknown".
 * - Completed, with flags: status "ok", ran true, totals.flags > 0, validity "current" | "outdated" | "unknown".
 * - Never ran: status "not_started", ran false, flags [], totals null, validity "unknown".
 * - History cannot be established: status "unavailable", ran null, totals null, validity "unknown".
 * - Known assessment, details unavailable: status "unavailable", ran true, flags [], totals null, validity "unknown".
 * - Historical assessment, validity unestablishable: status "ok", ran true, evaluatedFingerprint null, validity "unknown".
 * - Outdated: status "ok", ran true, validity "outdated".
 * - Current: status "ok", ran true, validity "current".
 *
 * Consistency rules:
 * - validity is "unknown" whenever status is not "ok".
 * - totals is null unless Flow Check completed and its details are readable.
 * - An empty flags list with status "unavailable" is not a confirmed zero-flag result.
 * - ran true with status "unavailable" means a known assessment whose details are unavailable.
 */
export type SnapshotFlow = {
  /** Load status for Flow Check state. See Assessment state table in docs/paper-snapshot-principles.md. */
  status: SnapshotLoadStatus;
  /** true = confirmed to have run; false = confirmed never to have run; null = history cannot be established. */
  ran: boolean | null;
  at: number | null;
  /** Fingerprint of the academic inputs the analysis actually evaluated; null for historical results. */
  evaluatedFingerprint: string | null;
  /**
   * Compare evaluatedFingerprint with the current source.contentHash.
   * "unknown" when evaluatedFingerprint is null, current source.contentHash is null, or status is not "ok".
   * Two null fingerprints never establish validity (never "current").
   */
  validity: SnapshotValidity;
  /**
   * A flag without a reliable sentence id never attaches to current writing; Pau judges whether
   * the concern still applies. A matching sentence ID alone is insufficient to establish that a
   * historical flag applies to current writing. Automatic attachment requires both the stable
   * sentence id and the analyzed content to match (analyzedSentenceHash vs the current sentence's
   * hash). When either cannot be verified, the flag remains historical context available to Pau
   * for independent judgment. Pau may independently determine whether the original concern still
   * applies.
   *
   * Note: an empty flags list with status "unavailable" is not a confirmed zero-flag result.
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
  /**
   * Null when there is no completed analysis to count or its details are unavailable.
   * A member is null when that count cannot be established; 0 is only a confirmed zero.
   */
  totals: {
    flags: number | null;
    fixed: number | null;
    skipped: number | null;
    open: number | null;
  } | null;
  formatting: { done: boolean; confirmed: boolean } | null;
};

/**
 * Grade state. See the Assessment state table in docs/paper-snapshot-principles.md.
 * Note: grade has no flags; "completed with zero flags / with flags" applies to Flow Check only.
 * For grade, the equivalent of completion is latest not null.
 * - Completed grade: status "ok", hasGrade true, latest not null, historyCount >= 1.
 * - Never graded: status "not_started", hasGrade false, latest null, historyCount 0.
 * - History cannot be established: status "unavailable", hasGrade null, latest null, historyCount null.
 * - Known grade, details unavailable: status "unavailable", hasGrade true, latest null, historyCount >= 1 (or null if the count cannot be established).
 * - Historical grade, validity unestablishable: status "ok", hasGrade true, latest not null, latest.evaluatedFingerprint null, latest.validity "unknown".
 * - Outdated: status "ok", hasGrade true, latest not null, latest.validity "outdated".
 * - Current: status "ok", hasGrade true, latest not null, latest.validity "current".
 *
 * Consistency rule: validity is "unknown" whenever status is not "ok".
 */
export type SnapshotGrade = {
  /** Load status for grade state. See Assessment state table in docs/paper-snapshot-principles.md. */
  status: SnapshotLoadStatus;
  /** true = at least one grade is confirmed to exist; false = confirmed never graded; null = existence cannot be established. Known grade existence stays readable whether or not historyCount or the latest details are readable. */
  hasGrade: boolean | null;
  latest: {
    at: number;
    totalPercent: number;
    letterGrade?: string;
    criteria: unknown[];
    citationAudit?: unknown;
    /** Fingerprint of the academic inputs the grade actually evaluated; null for historical results. */
    evaluatedFingerprint: string | null;
    sectionHashes: Record<string, string> | null;
    /**
     * Compare evaluatedFingerprint with the current source.contentHash.
     * "unknown" when evaluatedFingerprint is null, current source.contentHash is null, or grade.status is not "ok".
     * Two null fingerprints never establish validity (never "current").
     */
    validity: SnapshotValidity;
  } | null;
  /** Total saved grades. null = cannot be established; 0 = confirmed no grades. */
  historyCount: number | null;
};
