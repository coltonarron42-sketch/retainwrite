import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  assignmentRequirementsSchema,
  type AssignmentRequirements,
} from "@/lib/assignment/schema";
import {
  PAPER_SNAPSHOT_CONTRACT_VERSION,
  type PaperSnapshot,
  type SnapshotAssignment,
  type SnapshotAssignmentComponentName,
  type SnapshotAssignmentLimitation,
  type SnapshotAssignmentLimitationReason,
  type SnapshotConversation,
  type SnapshotConversationLimitation,
  type SnapshotConversationLimitationReason,
  type SnapshotConversationTurn,
  type SnapshotLegacy,
  type SnapshotPartialLoadStatus,
} from "@/lib/papers/paper-snapshot";
import {
  buildPaperSnapshotContent,
  type LegacyVerification,
  type PaperSnapshotContent,
  type SnapshotAutosaveRow,
  type SnapshotSentenceTableRow,
} from "@/lib/server/papers/paper-snapshot-content";

const SHARED_DOCUMENT_KEY = "shared_document";
const SHARED_DOCUMENT_REVISIONS_KEY = "shared_document:revisions";
const LOOP_SESSION_KEY = "loop_session";
const CONVERSATION_MEMORY_KEY = "conversation_memory";
const PAPER_CONTEXT_KEY = "paper_context";
const SOURCE_MODE_PROP = "ki" + "nd";

export type SnapshotReadOutcome<T> = { ok: true; value: T } | { ok: false };

export type SnapshotAssignmentRow = {
  raw_text?: unknown;
  requirements?: unknown;
};

export type SnapshotAssignmentFileRow = {
  kind?: unknown;
  filename?: unknown;
  mime?: unknown;
};

export type D2AssignmentComponentName = SnapshotAssignmentComponentName;

export type D2AssignmentLimitationReason = SnapshotAssignmentLimitationReason;

export type D2AssignmentLimitation = SnapshotAssignmentLimitation;

export type D2AssignmentSnapshot = SnapshotAssignment;

export type D2ConversationTurn = SnapshotConversationTurn;

export type D2ConversationLimitationReason = SnapshotConversationLimitationReason;

export type D2ConversationLimitation = SnapshotConversationLimitation;

export type D2ConversationSnapshot = SnapshotConversation;

export type D2LegacySnapshot = SnapshotLegacy;

export type PaperSnapshotD2 = Pick<
  PaperSnapshot,
  | "contractVersion"
  | "paperId"
  | "userId"
  | "status"
  | "title"
  | "sections"
  | "assignment"
  | "conversation"
  | "counts"
  | "legacy"
> & {
  source: Omit<PaperSnapshot["source"], "contentHash">;
};

export type PaperSnapshotLegacyDiagnostics = {
  sharedDocumentPresent: boolean | null;
  revisionsPresent: boolean | null;
  hasLoopSession: boolean | null;
  legacyDraftSectionIds: string[] | null;
  verificationStatus:
    | "not_applicable"
    | "verified_fallback"
    | "no_legacy_rows"
    | "blocked_by_revisions"
    | "unverified"
    | "malformed_legacy"
    | "read_failed";
};

export type PaperSnapshotD2Result =
  | {
      found: true;
      snapshot: PaperSnapshotD2;
      diagnostics: PaperSnapshotLegacyDiagnostics;
    }
  | { found: false; reason: "not_found" | "unavailable" };

function readSourceMode(source: Pick<PaperSnapshotContent, "source">["source"]): string {
  const mode = (source as Record<string, unknown>)[SOURCE_MODE_PROP];
  return typeof mode === "string" ? mode : "unavailable";
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function makeUnavailableContent(paperId: string, userId: string): PaperSnapshotContent {
  return {
    contractVersion: PAPER_SNAPSHOT_CONTRACT_VERSION,
    paperId,
    userId,
    status: "unavailable",
    source: {
      [SOURCE_MODE_PROP]: "unavailable",
      docVersion: null,
      updatedAt: null,
      updatedBy: null,
    } as PaperSnapshotContent["source"],
    title: null,
    sections: [],
  };
}

function hasNonBlankString(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function hasMeaningfulLength(value: AssignmentRequirements["length"]["value"]): boolean {
  if (!value) return false;
  return (
    (typeof value.pagesMin === "number" && Number.isFinite(value.pagesMin)) ||
    (typeof value.pagesMax === "number" && Number.isFinite(value.pagesMax)) ||
    (typeof value.wordsMin === "number" && Number.isFinite(value.wordsMin)) ||
    (typeof value.wordsMax === "number" && Number.isFinite(value.wordsMax)) ||
    (typeof value.wordsEstimateMin === "number" && Number.isFinite(value.wordsEstimateMin)) ||
    (typeof value.wordsEstimateMax === "number" && Number.isFinite(value.wordsEstimateMax)) ||
    hasNonBlankString(value.raw)
  );
}

function hasMeaningfulRequiredSources(
  value: AssignmentRequirements["requiredSources"]["value"],
): boolean {
  if (!value) return false;
  return (
    (typeof value.countMin === "number" && Number.isFinite(value.countMin)) ||
    (typeof value.countMax === "number" && Number.isFinite(value.countMax)) ||
    hasNonBlankString(value.types) ||
    typeof value.scholarlyRequired === "boolean" ||
    hasNonBlankString(value.notes)
  );
}

function hasMeaningfulRequirements(req: AssignmentRequirements): boolean {
  if (
    hasNonBlankString(req.course.value) ||
    hasNonBlankString(req.instructor?.value) ||
    hasNonBlankString(req.paperType.value) ||
    hasNonBlankString(req.topic.value) ||
    hasNonBlankString(req.promptQuestion.value) ||
    hasNonBlankString(req.citationStyle.value) ||
    hasNonBlankString(req.citationStyleOther) ||
    hasNonBlankString(req.dueDate.value) ||
    hasNonBlankString(req.otherInstructions.value)
  ) {
    return true;
  }
  if (hasMeaningfulLength(req.length.value)) return true;
  if (hasMeaningfulRequiredSources(req.requiredSources.value)) return true;
  if (Array.isArray(req.formattingRules.value) && req.formattingRules.value.length > 0) {
    return true;
  }
  if (
    Array.isArray(req.structuralRequirements.value) &&
    req.structuralRequirements.value.length > 0
  ) {
    return true;
  }
  if (Array.isArray(req.rubricCriteria.value) && req.rubricCriteria.value.length > 0) {
    return true;
  }
  if (Array.isArray(req.providedReadings.value) && req.providedReadings.value.length > 0) {
    return true;
  }
  if (Array.isArray(req.providedSources?.value) && req.providedSources.value.length > 0) {
    return true;
  }
  if (req.aiPolicy.source !== "missing" && hasNonBlankString(req.aiPolicy.value)) return true;
  if (req.language.source !== "missing" && hasNonBlankString(req.language.value)) return true;
  return false;
}

function projectRubric(req: AssignmentRequirements): SnapshotAssignment["rubric"] {
  const rawList = req.rubricCriteria.value;
  if (!Array.isArray(rawList) || rawList.length === 0) return [];
  const out: SnapshotAssignment["rubric"] = [];
  for (const item of rawList) {
    if (item.name.trim().length === 0) continue;
    const entry: SnapshotAssignment["rubric"][number] = { name: item.name };
    if (typeof item.weight === "number" && Number.isFinite(item.weight)) {
      entry.weight = item.weight;
    }
    if (typeof item.notes === "string") {
      entry.notes = item.notes;
    }
    out.push(entry);
  }
  return out;
}

function projectProvidedSources(
  req: AssignmentRequirements,
): SnapshotAssignment["providedSources"] {
  const combined = [
    ...(Array.isArray(req.providedReadings.value) ? req.providedReadings.value : []),
    ...(Array.isArray(req.providedSources?.value) ? req.providedSources.value : []),
  ];
  if (combined.length === 0) return [];

  const seen = new Set<string>();
  const out: SnapshotAssignment["providedSources"] = [];
  for (const item of combined) {
    const projected: SnapshotAssignment["providedSources"][number] = {};
    if (hasNonBlankString(item.title)) projected.title = item.title;
    if (hasNonBlankString(item.author)) projected.author = item.author;
    if (hasNonBlankString(item.year)) projected.year = item.year;
    if (hasNonBlankString(item.url)) projected.url = item.url;
    if (hasNonBlankString(item.notes)) projected.notes = item.notes;
    if (Object.keys(projected).length === 0) continue;

    const dedupeKey = JSON.stringify([
      projected.title ?? null,
      projected.author ?? null,
      projected.year ?? null,
      projected.url ?? null,
      projected.notes ?? null,
    ]);
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    out.push(projected);
  }
  return out;
}

function projectRequiredSources(
  req: AssignmentRequirements,
): SnapshotAssignment["requiredSources"] {
  const value = req.requiredSources.value;
  if (!value) return null;
  const projected: NonNullable<SnapshotAssignment["requiredSources"]> = {};
  if (typeof value.countMin === "number" && Number.isFinite(value.countMin)) {
    projected.countMin = value.countMin;
  }
  if (typeof value.countMax === "number" && Number.isFinite(value.countMax)) {
    projected.countMax = value.countMax;
  }
  if (hasNonBlankString(value.types)) {
    projected.types = value.types;
  }
  if (typeof value.scholarlyRequired === "boolean") {
    projected.scholarlyRequired = value.scholarlyRequired;
  }
  if (hasNonBlankString(value.notes)) {
    projected.notes = value.notes;
  }
  return Object.keys(projected).length > 0 ? projected : null;
}

function parsePaperContextReadings(row: SnapshotAutosaveRow | null): {
  status: SnapshotPartialLoadStatus;
  readings: SnapshotAssignment["readings"];
  malformed: boolean;
  excludedCount: number | null;
} {
  if (row === null) {
    return { status: "not_started", readings: [], malformed: false, excludedCount: 0 };
  }
  if (typeof row.draft_text !== "string" || row.draft_text.trim().length === 0) {
    return { status: "unavailable", readings: [], malformed: true, excludedCount: null };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(row.draft_text);
  } catch {
    return { status: "unavailable", readings: [], malformed: true, excludedCount: null };
  }

  if (!isPlainRecord(parsed) || parsed.v !== 1) {
    return { status: "unavailable", readings: [], malformed: true, excludedCount: null };
  }

  if (parsed.readings === undefined || parsed.readings === null) {
    return { status: "empty", readings: [], malformed: false, excludedCount: 0 };
  }

  if (!Array.isArray(parsed.readings)) {
    return { status: "unavailable", readings: [], malformed: true, excludedCount: null };
  }

  const readings: SnapshotAssignment["readings"] = [];
  let malformedCount = 0;
  for (const rawItem of parsed.readings) {
    if (!isPlainRecord(rawItem)) {
      malformedCount += 1;
      continue;
    }
    if (typeof rawItem.title !== "string" || typeof rawItem.text !== "string") {
      malformedCount += 1;
      continue;
    }
    if (
      rawItem.url !== undefined &&
      rawItem.url !== null &&
      typeof rawItem.url !== "string"
    ) {
      malformedCount += 1;
      continue;
    }
    const entry: SnapshotAssignment["readings"][number] = {
      title: rawItem.title,
      text: rawItem.text,
    };
    if (typeof rawItem.url === "string" && rawItem.url.trim().length > 0) {
      entry.url = rawItem.url;
    }
    readings.push(entry);
  }

  if (readings.length > 0 && malformedCount > 0) {
    return {
      status: "partial",
      readings,
      malformed: true,
      excludedCount: malformedCount,
    };
  }
  if (readings.length === 0 && malformedCount > 0) {
    return {
      status: "unavailable",
      readings: [],
      malformed: true,
      excludedCount: malformedCount,
    };
  }
  return {
    status: readings.length > 0 ? "ok" : "empty",
    readings,
    malformed: false,
    excludedCount: 0,
  };
}

function parseAssignmentFiles(
  rows: readonly SnapshotAssignmentFileRow[],
  assignmentMissing: boolean,
): {
  status: SnapshotPartialLoadStatus;
  files: SnapshotAssignment["files"];
  malformed: boolean;
  excludedCount: number | null;
} {
  if (!Array.isArray(rows)) {
    return { status: "unavailable", files: [], malformed: true, excludedCount: null };
  }

  const files: SnapshotAssignment["files"] = [];
  let malformedCount = 0;
  for (const row of rows) {
    if (!isPlainRecord(row)) {
      malformedCount += 1;
      continue;
    }
    if (
      row.filename !== undefined &&
      row.filename !== null &&
      typeof row.filename !== "string"
    ) {
      malformedCount += 1;
      continue;
    }
    if (row.mime !== undefined && row.mime !== null && typeof row.mime !== "string") {
      malformedCount += 1;
      continue;
    }
    const rowType = row.kind;
    if (rowType === "paste" || rowType === "link") {
      // Legitimate pasted text and link intake rows are not file uploads.
      continue;
    }
    if (rowType !== "file") {
      // Missing or unrecognized row type cannot be classified safely; treat as malformed.
      malformedCount += 1;
      continue;
    }
    if (
      typeof row.filename !== "string" ||
      row.filename.trim().length === 0 ||
      typeof row.mime !== "string" ||
      row.mime.trim().length === 0
    ) {
      malformedCount += 1;
      continue;
    }
    files.push({ filename: row.filename, mime: row.mime });
  }

  if (files.length > 0 && malformedCount > 0) {
    return { status: "partial", files, malformed: true, excludedCount: malformedCount };
  }
  if (files.length === 0 && malformedCount > 0) {
    return { status: "unavailable", files: [], malformed: true, excludedCount: malformedCount };
  }
  if (files.length > 0) {
    return { status: "ok", files, malformed: false, excludedCount: 0 };
  }
  return {
    status: assignmentMissing ? "not_started" : "empty",
    files: [],
    malformed: false,
    excludedCount: 0,
  };
}

export function buildD2AssignmentSnapshot(input: {
  assignmentRead: SnapshotReadOutcome<SnapshotAssignmentRow | null>;
  filesRead: SnapshotReadOutcome<readonly SnapshotAssignmentFileRow[]>;
  paperContextRead: SnapshotReadOutcome<SnapshotAutosaveRow | null>;
}): D2AssignmentSnapshot {
  const { assignmentRead, filesRead, paperContextRead } = input;
  const limitations: D2AssignmentLimitation[] = [];

  let rawText: string | null = null;
  let requirements: AssignmentRequirements | null = null;
  let rubric: SnapshotAssignment["rubric"] = [];
  let providedSources: SnapshotAssignment["providedSources"] = [];
  let requiredSources: SnapshotAssignment["requiredSources"] = null;

  let rawTextStatus: SnapshotPartialLoadStatus = "not_started";
  let requirementsStatus: SnapshotPartialLoadStatus = "not_started";
  let rubricStatus: SnapshotPartialLoadStatus = "not_started";
  let providedSourcesStatus: SnapshotPartialLoadStatus = "not_started";
  let requiredSourcesStatus: SnapshotPartialLoadStatus = "not_started";

  const assignmentRowMissing = assignmentRead.ok && assignmentRead.value === null;

  if (!assignmentRead.ok) {
    rawTextStatus = "unavailable";
    requirementsStatus = "unavailable";
    rubricStatus = "unavailable";
    providedSourcesStatus = "unavailable";
    requiredSourcesStatus = "unavailable";
    limitations.push(
      { component: "rawText", reason: "query_failed" },
      { component: "requirements", reason: "query_failed" },
      { component: "rubric", reason: "query_failed" },
      { component: "providedSources", reason: "query_failed" },
      { component: "requiredSources", reason: "query_failed" },
    );
  } else if (assignmentRead.value !== null) {
    const row = assignmentRead.value;
    if (!isPlainRecord(row)) {
      rawTextStatus = "unavailable";
      requirementsStatus = "unavailable";
      rubricStatus = "unavailable";
      providedSourcesStatus = "unavailable";
      requiredSourcesStatus = "unavailable";
      limitations.push(
        { component: "rawText", reason: "malformed" },
        { component: "requirements", reason: "malformed" },
        { component: "rubric", reason: "malformed" },
        { component: "providedSources", reason: "malformed" },
        { component: "requiredSources", reason: "malformed" },
      );
    } else {
      if (row.raw_text === null || row.raw_text === undefined) {
        rawText = null;
        rawTextStatus = "empty";
      } else if (typeof row.raw_text === "string") {
        rawText = row.raw_text;
        rawTextStatus = row.raw_text.trim().length > 0 ? "ok" : "empty";
      } else {
        rawText = null;
        rawTextStatus = "unavailable";
        limitations.push({ component: "rawText", reason: "malformed" });
      }

      const rawReq = row.requirements;
      if (
        rawReq === null ||
        rawReq === undefined ||
        (isPlainRecord(rawReq) && Object.keys(rawReq).length === 0)
      ) {
        requirements = null;
        rubric = [];
        providedSources = [];
        requiredSources = null;
        requirementsStatus = "empty";
        rubricStatus = "empty";
        providedSourcesStatus = "empty";
        requiredSourcesStatus = "empty";
      } else {
        const parsedReq = assignmentRequirementsSchema.safeParse(rawReq);
        if (!parsedReq.success) {
          requirements = null;
          rubric = [];
          providedSources = [];
          requiredSources = null;
          requirementsStatus = "unavailable";
          rubricStatus = "unavailable";
          providedSourcesStatus = "unavailable";
          requiredSourcesStatus = "unavailable";
          limitations.push(
            { component: "requirements", reason: "malformed" },
            { component: "rubric", reason: "malformed" },
            { component: "providedSources", reason: "malformed" },
            { component: "requiredSources", reason: "malformed" },
          );
        } else {
          requirements = parsedReq.data;
          rubric = projectRubric(requirements);
          providedSources = projectProvidedSources(requirements);
          requiredSources = projectRequiredSources(requirements);
          requirementsStatus = hasMeaningfulRequirements(requirements) ? "ok" : "empty";
          rubricStatus = rubric.length > 0 ? "ok" : "empty";
          providedSourcesStatus = providedSources.length > 0 ? "ok" : "empty";
          requiredSourcesStatus = requiredSources !== null ? "ok" : "empty";
        }
      }
    }
  }

  let files: SnapshotAssignment["files"] = [];
  let filesStatus: SnapshotPartialLoadStatus = "unavailable";
  if (!filesRead.ok) {
    filesStatus = "unavailable";
    limitations.push({ component: "files", reason: "query_failed" });
  } else {
    const parsedFiles = parseAssignmentFiles(filesRead.value, assignmentRowMissing);
    files = parsedFiles.files;
    filesStatus = parsedFiles.status;
    if (parsedFiles.malformed) {
      limitations.push(
        parsedFiles.excludedCount !== null
          ? { component: "files", reason: "malformed", excludedCount: parsedFiles.excludedCount }
          : { component: "files", reason: "malformed" },
      );
    }
  }

  let readings: SnapshotAssignment["readings"] = [];
  let readingsStatus: SnapshotPartialLoadStatus = "unavailable";
  if (!paperContextRead.ok) {
    readingsStatus = "unavailable";
    limitations.push({ component: "readings", reason: "query_failed" });
  } else {
    const parsedReadings = parsePaperContextReadings(paperContextRead.value);
    readings = parsedReadings.readings;
    readingsStatus = parsedReadings.status;
    if (parsedReadings.malformed) {
      limitations.push(
        parsedReadings.excludedCount !== null
          ? {
              component: "readings",
              reason: "malformed",
              excludedCount: parsedReadings.excludedCount,
            }
          : { component: "readings", reason: "malformed" },
      );
    }
  }

  const components: Record<D2AssignmentComponentName, SnapshotPartialLoadStatus> = {
    rawText: rawTextStatus,
    requirements: requirementsStatus,
    rubric: rubricStatus,
    providedSources: providedSourcesStatus,
    requiredSources: requiredSourcesStatus,
    files: filesStatus,
    readings: readingsStatus,
  };

  const hasReadableContent =
    rawTextStatus === "ok" ||
    requirementsStatus === "ok" ||
    rubricStatus === "ok" ||
    providedSourcesStatus === "ok" ||
    requiredSourcesStatus === "ok" ||
    filesStatus === "ok" ||
    filesStatus === "partial" ||
    readingsStatus === "ok" ||
    readingsStatus === "partial";

  let status: SnapshotPartialLoadStatus;
  if (limitations.length > 0) {
    status = hasReadableContent ? "partial" : "unavailable";
  } else if (hasReadableContent) {
    status = "ok";
  } else if (assignmentRowMissing) {
    status = "not_started";
  } else {
    status = "empty";
  }

  return {
    status,
    rawText,
    requirements,
    rubric,
    providedSources,
    requiredSources,
    files,
    readings,
    components,
    limitations,
  };
}

function resolveTurnChannel(rawChannel: unknown): D2ConversationTurn["channel"] {
  // Live writers hardcode "typed" across typed, dictation, and voice-transcribed turns,
  // and legacy parsing coerces missing values to "typed" on rewrite. Only explicit "voice"
  // or "dictation" values are never fabricated by defaults; "typed" and other values stay unknown.
  if (rawChannel === "voice") return "voice";
  if (rawChannel === "dictation") return "dictation";
  return "unknown";
}

export function buildD2ConversationSnapshot(
  conversationRead: SnapshotReadOutcome<SnapshotAutosaveRow | null>,
): D2ConversationSnapshot {
  if (!conversationRead.ok) {
    return {
      status: "unavailable",
      turns: [],
      excludedMalformedCount: null,
      limitations: [{ reason: "query_failed" }],
    };
  }
  if (conversationRead.value === null) {
    return {
      status: "not_started",
      turns: [],
      excludedMalformedCount: 0,
      limitations: [],
    };
  }

  const rawText = conversationRead.value.draft_text;
  if (typeof rawText !== "string" || rawText.trim().length === 0) {
    return {
      status: "unavailable",
      turns: [],
      excludedMalformedCount: null,
      limitations: [{ reason: "malformed" }],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      status: "unavailable",
      turns: [],
      excludedMalformedCount: null,
      limitations: [{ reason: "malformed" }],
    };
  }

  if (!isPlainRecord(parsed) || parsed.v !== 1 || !Array.isArray(parsed.turns)) {
    return {
      status: "unavailable",
      turns: [],
      excludedMalformedCount: null,
      limitations: [{ reason: "malformed" }],
    };
  }

  const turns: D2ConversationTurn[] = [];
  let malformedCount = 0;
  for (const item of parsed.turns) {
    if (!isPlainRecord(item)) {
      malformedCount += 1;
      continue;
    }
    const who = item.who === "student" || item.who === "pau" ? item.who : null;
    if (!who || typeof item.text !== "string") {
      malformedCount += 1;
      continue;
    }
    if (item.text.trim().length === 0) continue;

    const id =
      typeof item.id === "string" && item.id.trim().length > 0 ? item.id.trim() : null;
    const at =
      typeof item.at === "string" && item.at.trim().length > 0 ? item.at.trim() : null;
    const sectionKey =
      typeof item.sectionKey === "string" && item.sectionKey.trim().length > 0
        ? item.sectionKey.trim()
        : null;
    const flagId =
      typeof item.flagId === "string" && item.flagId.trim().length > 0
        ? item.flagId.trim()
        : null;

    turns.push({
      id,
      who,
      text: item.text,
      at,
      sectionKey,
      flagId,
      channel: resolveTurnChannel(item.channel),
    });
  }

  if (turns.length > 0 && malformedCount > 0) {
    return {
      status: "partial",
      turns,
      excludedMalformedCount: malformedCount,
      limitations: [{ reason: "malformed", excludedCount: malformedCount }],
    };
  }
  if (turns.length === 0 && malformedCount > 0) {
    return {
      status: "unavailable",
      turns: [],
      excludedMalformedCount: malformedCount,
      limitations: [{ reason: "malformed", excludedCount: malformedCount }],
    };
  }

  return {
    status: turns.length > 0 ? "ok" : "empty",
    turns,
    excludedMalformedCount: 0,
    limitations: [],
  };
}

export function computePaperSnapshotCounts(
  content: Pick<PaperSnapshot, "status" | "sections"> | PaperSnapshotContent | PaperSnapshotD2,
): PaperSnapshot["counts"] {
  if (content.status === "unavailable") {
    return {
      sentences: null,
      openNotes: null,
      emptySectionIds: null,
    };
  }
  if (content.status === "not_started") {
    return {
      sentences: 0,
      openNotes: 0,
      emptySectionIds: [],
    };
  }

  let sentences = 0;
  let openNotes = 0;
  const emptySectionIds: string[] = [];

  for (const section of content.sections) {
    sentences += section.sentences.length;
    if (section.sentences.length === 0) {
      emptySectionIds.push(section.id);
    }
    for (const note of section.notes) {
      if (note.addressed !== true) {
        openNotes += 1;
      }
    }
  }

  return {
    sentences,
    openNotes,
    emptySectionIds,
  };
}

function extractLegacyDraftSectionId(fieldKey: string): string | null {
  if (!fieldKey.startsWith("draft:") || fieldKey.endsWith(":wip")) return null;
  if (fieldKey.endsWith(":sentences")) {
    const secId = fieldKey.slice("draft:".length, -":sentences".length);
    return secId.length > 0 ? secId : null;
  }
  const secId = fieldKey.slice("draft:".length);
  return secId.length > 0 ? secId : null;
}

function extractHasLoopSession(
  loopSessionRead?: SnapshotReadOutcome<SnapshotAutosaveRow | null>,
): boolean | null {
  if (!loopSessionRead || !loopSessionRead.ok) return null;
  return Boolean(
    loopSessionRead.value &&
      typeof loopSessionRead.value.draft_text === "string" &&
      loopSessionRead.value.draft_text.trim().length > 0,
  );
}

function extractLegacyDraftSectionIds(
  draftRowsRead?: SnapshotReadOutcome<readonly SnapshotAutosaveRow[]>,
  sentenceTableRead?: SnapshotReadOutcome<readonly SnapshotSentenceTableRow[]>,
): string[] | null {
  if (!draftRowsRead?.ok || !sentenceTableRead?.ok) return null;
  const seen = new Set<string>();
  for (const row of draftRowsRead.value) {
    if (
      typeof row.field_key !== "string" ||
      typeof row.draft_text !== "string" ||
      row.draft_text.trim().length === 0
    ) {
      continue;
    }
    const secId = extractLegacyDraftSectionId(row.field_key);
    if (secId) seen.add(secId);
  }
  for (const row of sentenceTableRead.value) {
    if (
      typeof row.section_key !== "string" ||
      typeof row.sentence_text !== "string" ||
      row.sentence_text.trim().length === 0
    ) {
      continue;
    }
    const secId = row.section_key.trim();
    if (secId) seen.add(secId);
  }
  return [...seen].sort();
}

export function buildD2LegacySnapshot(input: {
  content: Pick<PaperSnapshotContent, "status" | "source">;
  sharedDocumentPresent?: boolean | null;
  revisionsPresent?: boolean | null;
  loopSessionRead?: SnapshotReadOutcome<SnapshotAutosaveRow | null>;
  draftRowsRead?: SnapshotReadOutcome<readonly SnapshotAutosaveRow[]>;
  sentenceTableRead?: SnapshotReadOutcome<readonly SnapshotSentenceTableRow[]>;
}): D2LegacySnapshot {
  const {
    content,
    sharedDocumentPresent,
    revisionsPresent,
    loopSessionRead,
    draftRowsRead,
    sentenceTableRead,
  } = input;
  const sourceMode = readSourceMode(content.source);

  // Skeleton papers (and papers with Skeleton revision history) never receive legacy
  // academic data through this block; represent inapplicability explicitly.
  if (
    sourceMode === "skeleton" ||
    sharedDocumentPresent === true ||
    revisionsPresent === true
  ) {
    return {
      status: "not_applicable",
      usedFallback: false,
      hasLoopSession: null,
      legacyDraftSectionIds: null,
    };
  }

  if (sourceMode === "not_started") {
    return {
      status: "not_started",
      usedFallback: false,
      hasLoopSession: false,
      legacyDraftSectionIds: [],
    };
  }

  // Restrict legacy academic metadata strictly to verified fallback papers.
  if (sourceMode !== "legacy_fallback") {
    return {
      status: "unavailable",
      usedFallback: false,
      hasLoopSession: null,
      legacyDraftSectionIds: null,
    };
  }

  const hasLoopSession = extractHasLoopSession(loopSessionRead);
  const legacyDraftSectionIds = extractLegacyDraftSectionIds(
    draftRowsRead,
    sentenceTableRead,
  );

  let status: D2LegacySnapshot["status"];
  if (hasLoopSession !== null && legacyDraftSectionIds !== null) {
    status = "ok";
  } else if (hasLoopSession !== null || legacyDraftSectionIds !== null) {
    status = "partial";
  } else {
    status = "unavailable";
  }

  return {
    status,
    usedFallback: true,
    hasLoopSession,
    legacyDraftSectionIds,
  };
}

async function readAutosaveByKey(
  supabase: SupabaseClient,
  paperId: string,
  userId: string,
  fieldKey: string,
): Promise<SnapshotReadOutcome<SnapshotAutosaveRow | null>> {
  try {
    const { data, error } = await supabase
      .from("paper_autosaves")
      .select("field_key, draft_text, updated_at")
      .eq("paper_id", paperId)
      .eq("user_id", userId)
      .eq("field_key", fieldKey)
      .maybeSingle();
    if (error) return { ok: false };
    if (data === null || data === undefined) return { ok: true, value: null };
    return { ok: true, value: data as SnapshotAutosaveRow };
  } catch {
    return { ok: false };
  }
}

async function readLegacyDraftAutosaves(
  supabase: SupabaseClient,
  paperId: string,
  userId: string,
): Promise<SnapshotReadOutcome<SnapshotAutosaveRow[]>> {
  try {
    const { data, error } = await supabase
      .from("paper_autosaves")
      .select("field_key, draft_text, updated_at")
      .eq("paper_id", paperId)
      .eq("user_id", userId)
      .like("field_key", "draft:%");
    if (error) return { ok: false };
    if (data === null || data === undefined) return { ok: true, value: [] };
    if (!Array.isArray(data)) return { ok: false };
    return { ok: true, value: data as SnapshotAutosaveRow[] };
  } catch {
    return { ok: false };
  }
}

async function readSentenceTableRows(
  supabase: SupabaseClient,
  paperId: string,
  userId: string,
): Promise<SnapshotReadOutcome<SnapshotSentenceTableRow[]>> {
  try {
    const { data, error } = await supabase
      .from("paper_draft_sentences")
      .select("section_key, sentence_id, position, sentence_text, source_idea_ids")
      .eq("paper_id", paperId)
      .eq("user_id", userId)
      .order("position", { ascending: true });
    if (error) return { ok: false };
    if (data === null || data === undefined) return { ok: true, value: [] };
    if (!Array.isArray(data)) return { ok: false };
    return { ok: true, value: data as SnapshotSentenceTableRow[] };
  } catch {
    return { ok: false };
  }
}

async function readAssignmentRow(
  supabase: SupabaseClient,
  paperId: string,
  userId: string,
): Promise<SnapshotReadOutcome<SnapshotAssignmentRow | null>> {
  try {
    const { data, error } = await supabase
      .from("assignments")
      .select("raw_text, requirements")
      .eq("paper_id", paperId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) return { ok: false };
    if (data === null || data === undefined) return { ok: true, value: null };
    return { ok: true, value: data as SnapshotAssignmentRow };
  } catch {
    return { ok: false };
  }
}

async function readAssignmentFileRows(
  supabase: SupabaseClient,
  paperId: string,
  userId: string,
): Promise<SnapshotReadOutcome<SnapshotAssignmentFileRow[]>> {
  try {
    const { data, error } = await supabase
      .from("assignment_files")
      .select("kind, filename, mime")
      .eq("paper_id", paperId)
      .eq("user_id", userId)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) return { ok: false };
    if (data === null || data === undefined) return { ok: true, value: [] };
    if (!Array.isArray(data)) return { ok: false };
    return { ok: true, value: data as SnapshotAssignmentFileRow[] };
  } catch {
    return { ok: false };
  }
}

export async function loadPaperSnapshotD2(
  supabase: SupabaseClient,
  input: {
    paperId: string;
    userId: string;
    verifyLegacy?: LegacyVerification;
  },
): Promise<PaperSnapshotD2Result> {
  const { paperId, userId } = input;

  let paperRow: { id?: unknown } | null = null;
  try {
    const { data, error } = await supabase
      .from("papers")
      .select("id")
      .eq("id", paperId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) {
      return { found: false, reason: "unavailable" };
    }
    paperRow = data as { id?: unknown } | null;
  } catch {
    return { found: false, reason: "unavailable" };
  }

  if (!paperRow) {
    return { found: false, reason: "not_found" };
  }

  const [
    sharedDocRead,
    conversationRead,
    paperContextRead,
    assignmentRead,
    filesRead,
  ] = await Promise.all([
    readAutosaveByKey(supabase, paperId, userId, SHARED_DOCUMENT_KEY),
    readAutosaveByKey(supabase, paperId, userId, CONVERSATION_MEMORY_KEY),
    readAutosaveByKey(supabase, paperId, userId, PAPER_CONTEXT_KEY),
    readAssignmentRow(supabase, paperId, userId),
    readAssignmentFileRows(supabase, paperId, userId),
  ]);

  let content: PaperSnapshotContent;
  let legacy: D2LegacySnapshot;
  let diagnostics: PaperSnapshotLegacyDiagnostics;

  if (!sharedDocRead.ok) {
    content = makeUnavailableContent(paperId, userId);
    legacy = buildD2LegacySnapshot({
      content,
      sharedDocumentPresent: null,
    });
    diagnostics = {
      sharedDocumentPresent: null,
      revisionsPresent: null,
      hasLoopSession: null,
      legacyDraftSectionIds: null,
      verificationStatus: "read_failed",
    };
  } else if (sharedDocRead.value !== null) {
    // The Skeleton row itself establishes paper history; skip legacy reads entirely.
    content = buildPaperSnapshotContent({
      paperId,
      userId,
      autosaveRows: [sharedDocRead.value],
      sentenceTableRows: null,
    });
    legacy = buildD2LegacySnapshot({
      content,
      sharedDocumentPresent: true,
    });
    diagnostics = {
      sharedDocumentPresent: true,
      revisionsPresent: null,
      hasLoopSession: null,
      legacyDraftSectionIds: null,
      verificationStatus: "not_applicable",
    };
  } else {
    const [revisionsRead, loopSessionRead, draftRowsRead, sentenceTableRead] =
      await Promise.all([
        readAutosaveByKey(supabase, paperId, userId, SHARED_DOCUMENT_REVISIONS_KEY),
        readAutosaveByKey(supabase, paperId, userId, LOOP_SESSION_KEY),
        readLegacyDraftAutosaves(supabase, paperId, userId),
        readSentenceTableRows(supabase, paperId, userId),
      ]);

    const revisionsPresent = revisionsRead.ok ? revisionsRead.value !== null : null;
    const diagHasLoopSession = extractHasLoopSession(loopSessionRead);
    const diagLegacyDraftSectionIds = extractLegacyDraftSectionIds(
      draftRowsRead,
      sentenceTableRead,
    );

    if (
      !revisionsRead.ok ||
      !loopSessionRead.ok ||
      !draftRowsRead.ok ||
      !sentenceTableRead.ok
    ) {
      content = makeUnavailableContent(paperId, userId);
      legacy = buildD2LegacySnapshot({
        content,
        sharedDocumentPresent: false,
        revisionsPresent,
        loopSessionRead,
        draftRowsRead,
        sentenceTableRead,
      });
      diagnostics = {
        sharedDocumentPresent: false,
        revisionsPresent,
        hasLoopSession: diagHasLoopSession,
        legacyDraftSectionIds: diagLegacyDraftSectionIds,
        verificationStatus: "read_failed",
      };
    } else {
      const legacyAutosaves: SnapshotAutosaveRow[] = [];
      if (revisionsRead.value !== null) legacyAutosaves.push(revisionsRead.value);
      if (loopSessionRead.value !== null) legacyAutosaves.push(loopSessionRead.value);
      for (const row of draftRowsRead.value) {
        legacyAutosaves.push(row);
      }

      let observedVerified = false;
      const observedVerifyLegacy: LegacyVerification | undefined = input.verifyLegacy
        ? (args) => {
            const verdict = input.verifyLegacy!(args);
            if (verdict === "verified") observedVerified = true;
            return verdict;
          }
        : undefined;

      content = buildPaperSnapshotContent({
        paperId,
        userId,
        autosaveRows: legacyAutosaves,
        sentenceTableRows: sentenceTableRead.value,
        verifyLegacy: observedVerifyLegacy,
      });
      legacy = buildD2LegacySnapshot({
        content,
        sharedDocumentPresent: false,
        revisionsPresent,
        loopSessionRead,
        draftRowsRead,
        sentenceTableRead,
      });

      const sourceMode = readSourceMode(content.source);
      let verificationStatus: PaperSnapshotLegacyDiagnostics["verificationStatus"];
      if (revisionsPresent === true) {
        verificationStatus = "blocked_by_revisions";
      } else if (sourceMode === "legacy_fallback") {
        verificationStatus = "verified_fallback";
      } else if (sourceMode === "not_started") {
        verificationStatus = "no_legacy_rows";
      } else if (observedVerified) {
        verificationStatus = "malformed_legacy";
      } else {
        verificationStatus = "unverified";
      }

      diagnostics = {
        sharedDocumentPresent: false,
        revisionsPresent,
        hasLoopSession: diagHasLoopSession,
        legacyDraftSectionIds: diagLegacyDraftSectionIds,
        verificationStatus,
      };
    }
  }

  const counts = computePaperSnapshotCounts(content);
  const assignment = buildD2AssignmentSnapshot({
    assignmentRead,
    filesRead,
    paperContextRead,
  });
  const conversation = buildD2ConversationSnapshot(conversationRead);

  return {
    found: true,
    snapshot: {
      ...content,
      contractVersion: PAPER_SNAPSHOT_CONTRACT_VERSION,
      assignment,
      conversation,
      counts,
      legacy,
    },
    diagnostics,
  };
}
