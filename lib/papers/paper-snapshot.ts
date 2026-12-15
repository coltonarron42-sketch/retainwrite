/**
 * Canonical PaperSnapshot contract.
 * Every feature will read the student's paper from this one snapshot.
 */

import type { AssignmentRequirements } from "@/lib/assignment/schema";

type PaperSnapshot = {
  /** Contract shape version. Bump only when this type changes. */
  contractVersion: 1;

  paperId: string;
  userId: string;

  /** Where the paper content came from. */
  source: {
    kind: "skeleton" | "legacy_fallback";
    /** shared_document.version. 0 when built from the legacy fallback. */
    docVersion: number;
    /** shared_document.updatedAt, or the newest legacy row time for a fallback. */
    updatedAt: string;
    updatedBy: "student" | "pau" | "legacy";
    /** Hash of all section content hashes; lets older stored results compare without a version stamp. */
    contentHash: string;
  };

  title: string | null;

  /** Ordered as the student sees them in the Skeleton. */
  sections: SnapshotSection[];

  /** Thesis: first intro sentence, else the intro note, else "". */
  thesis: string;

  assignment: SnapshotAssignment;

  conversation: {
    turns: Array<{ id: string; who: "student" | "pau"; text: string; at: string | null; sectionKey: string | null; flagId: string | null }>;
  };

  flow: SnapshotFlow | null;
  grade: SnapshotGrade | null;

  counts: {
    sentences: number;
    openNotes: number;
    emptySectionIds: string[];
  };

  /** Legacy data kept only for fallback papers; never mixed into a Skeleton paper. */
  legacy: {
    usedFallback: boolean;
    hasLoopSession: boolean;
    legacyDraftSectionIds: string[];
  };
};

type SnapshotSection = {
  id: string;
  title: string;
  role: "intro" | "body" | "conclusion" | string;
  order: number;
  status: string;
  /** One entry per saved student sentence, from sectionStudentSentences. Never joined and re-split. */
  sentences: Array<{
    id: string;
    text: string;
    order: number;
    sourceIdeaIds: string[];
    updatedBy: "student" | "pau" | "legacy";
  }>;
  notes: Array<{
    id: string;
    text: string;
    addressed: boolean;
    tone: "idea" | "direction";
  }>;
  /** Hash of this section's student text, for per-section change detection. */
  textHash: string;
};

type SnapshotAssignment = {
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

type SnapshotFlow = {
  ran: boolean;
  at: number | null;
  /** docVersion the analysis was made from, when stamped. */
  analyzedDocVersion: number | null;
  outOfDate: boolean;
  flags: Array<{
    id: string;
    type: string;
    sectionId: string;
    /** Stable sentence id resolved from the snapshot; sentenceIndex kept for older stored flags. */
    sentenceId: string | null;
    sentenceIndex: number;
    reason: string;
    resolution: "open" | "fixed" | "skipped";
  }>;
  totals: { flags: number; fixed: number; skipped: number; open: number };
  formatting: { done: boolean; confirmed: boolean } | null;
};

type SnapshotGrade = {
  latest: {
    at: number;
    totalPercent: number;
    letterGrade?: string;
    criteria: unknown[];
    citationAudit?: unknown;
    /** docVersion the grade was made from, when stamped. */
    gradedDocVersion: number | null;
    sectionHashes: Record<string, string> | null;
    outOfDate: boolean;
  } | null;
  historyCount: number;
};
