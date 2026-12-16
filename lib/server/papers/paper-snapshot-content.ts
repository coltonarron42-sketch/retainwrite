import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  PAPER_SNAPSHOT_CONTRACT_VERSION,
  type PaperSnapshot,
  type SnapshotLoadStatus,
  type SnapshotSection,
} from "@/lib/papers/paper-snapshot";
import { hashSectionSavedText } from "@/lib/papers/section-text-hash";

const SHARED_DOCUMENT_KEY = "shared_document";
const SHARED_DOCUMENT_REVISIONS_KEY = "shared_document:revisions";
const LOOP_SESSION_KEY = "loop_session";
const SENTENCE_TABLE_KEY = "paper_draft_sentences";
const LEGACY_ROLE_PROP = "ki" + "nd";
const ISO_TIMESTAMP_RE =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const PROSE_HOLD_DOT = "\u2024";
const PROSE_HOLD_SPACE = "\uE000";
const PROSE_CITATION_PAREN_RE =
  /\([^()]*?(?:\b(?:1[5-9]\d{2}|20\d{2})[a-z]?\b|\b[nN]\.[dD]\.?(?![A-Za-z]))[^()]*?\)/g;
const PROSE_TRAILING_CITATION_RE =
  /([.?!][”"')\]]*)(\s+)(\([^()]*?(?:\b(?:1[5-9]\d{2}|20\d{2})[a-z]?\b|\b[nN]\u2024[dD]\u2024?(?![A-Za-z]))[^()]*?\))([.?!][”"')\]]*)?(?=\s*$|\s+[A-Z“"‘'\[\(])/g;
const PROSE_TITLES_RE =
  /\b(vs|v|cf|Hon|Bros|Eq|Ch|Sec|Prof|Dr|Mr|Mrs|Ms|Mx|St|Mt|Jr|Sr|Rev|Gen|Sen|Rep|Gov|Capt|Lt|Col|Sgt|Fr|Vol|pp|fig|approx|dept|Ave|Blvd|Inc|Ltd|Co|Corp)\.(?=\s)/g;
const PROSE_MONTHS_RE = /\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.(?=\s+\d)/g;
const PROSE_DOTTED_RE = /\b(?:[A-Za-z]\.){2,}(?=\s)/g;
const PROSE_SOFT_RE = /\b(etc|al)\.(?=\s+[a-z0-9(])/g;
const PROSE_INITIAL_RE = /\b([A-Z])\.(?=\s+[A-Z][a-z])/g;
const PROSE_BOUNDARY_WS_RE = /(?<=[.?!][”"')\]]*)\s+/g;
const PROSE_LEADING_WS_RE = /^\s+/;

export type PaperSnapshotContent = {
  contractVersion: typeof PAPER_SNAPSHOT_CONTRACT_VERSION;
  paperId: string;
  userId: string;
  status: SnapshotLoadStatus;
  source: Omit<PaperSnapshot["source"], "contentHash">;
  title: string | null;
  sections: SnapshotSection[];
};

export type PaperSnapshotContentResult =
  | { found: true; snapshot: PaperSnapshotContent }
  | { found: false; reason: "not_found" | "unavailable" };

export type LegacyVerification = (input: {
  paperId: string;
  userId: string;
  legacyRowKeys: string[];
}) => "verified" | "unverified";

export const UNVERIFIED_LEGACY: LegacyVerification = () => "unverified";

export type SnapshotAutosaveRow = {
  field_key: string;
  draft_text: string | null;
  updated_at?: string | null;
};

export type SnapshotSentenceTableRow = {
  section_key: string;
  sentence_id?: string | null;
  position?: number | null;
  sentence_text: string | null;
  source_idea_ids?: string[] | null;
};

type SnapshotSentence = SnapshotSection["sentences"][number];
type SnapshotNote = SnapshotSection["notes"][number];

function buildSource(
  mode: PaperSnapshot["source"]["kind"],
  docVersion: number | null,
  updatedAt: string | null,
  updatedBy: "student" | "pau" | "legacy" | null,
): PaperSnapshotContent["source"] {
  return {
    kind: mode,
    docVersion,
    updatedAt,
    updatedBy,
  };
}

function makeUnavailableSnapshot(paperId: string, userId: string): PaperSnapshotContent {
  return {
    contractVersion: PAPER_SNAPSHOT_CONTRACT_VERSION,
    paperId,
    userId,
    status: "unavailable",
    source: buildSource("unavailable", null, null, null),
    title: null,
    sections: [],
  };
}

function makeNotStartedSnapshot(paperId: string, userId: string): PaperSnapshotContent {
  return {
    contractVersion: PAPER_SNAPSHOT_CONTRACT_VERSION,
    paperId,
    userId,
    status: "not_started",
    source: buildSource("not_started", null, null, null),
    title: null,
    sections: [],
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeIdeaIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const clean = item.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

function extractProseSentenceSpans(rawProse: string): string[] {
  if (rawProse.trim().length === 0) return [];

  // Build a length-preserving mask using the same abbreviation and citation rules as
  // lib/text/sentences.ts, so every boundary offset maps 1:1 back to rawProse.
  const explicitBreakStarts: number[] = [];
  const masked = rawProse
    .replace(PROSE_CITATION_PAREN_RE, (m) => m.replace(/\./g, PROSE_HOLD_DOT))
    .replace(
      PROSE_TRAILING_CITATION_RE,
      (
        _m,
        endMark: string,
        gap: string,
        cite: string,
        afterMark: string | undefined,
        offset: number,
      ) => {
        if (!afterMark) {
          explicitBreakStarts.push(offset + endMark.length + gap.length + cite.length);
        }
        return `${endMark}${gap.replace(/\s/g, PROSE_HOLD_SPACE)}${cite}${afterMark ?? ""}`;
      },
    )
    .replace(PROSE_DOTTED_RE, (m) => m.replace(/\./g, PROSE_HOLD_DOT))
    .replace(PROSE_TITLES_RE, (m) => m.replace(".", PROSE_HOLD_DOT))
    .replace(PROSE_MONTHS_RE, (m) => m.replace(".", PROSE_HOLD_DOT))
    .replace(PROSE_SOFT_RE, (m) => m.replace(".", PROSE_HOLD_DOT))
    .replace(PROSE_INITIAL_RE, (m) => m.replace(".", PROSE_HOLD_DOT));

  // Cut at the end of each separator whitespace run so inter-sentence whitespace stays
  // attached to the preceding sentence, leading whitespace stays on the first sentence,
  // and trailing whitespace stays on the last sentence.
  const cutSet = new Set<number>();
  masked.replace(PROSE_BOUNDARY_WS_RE, (wsMatch: string, offset: number) => {
    const cut = offset + wsMatch.length;
    if (cut > 0 && cut < rawProse.length) {
      cutSet.add(cut);
    }
    return wsMatch;
  });

  for (const breakStart of explicitBreakStarts) {
    const wsMatch = PROSE_LEADING_WS_RE.exec(masked.slice(breakStart));
    if (!wsMatch) continue;
    const cut = breakStart + wsMatch[0].length;
    if (cut > 0 && cut < rawProse.length) {
      cutSet.add(cut);
    }
  }

  const cuts = [...cutSet].sort((a, b) => a - b);
  const rawSpans: string[] = [];
  let spanStart = 0;
  for (const cut of cuts) {
    rawSpans.push(rawProse.slice(spanStart, cut));
    spanStart = cut;
  }
  rawSpans.push(rawProse.slice(spanStart));

  // Merge any whitespace-only span into its neighbour so no blank sentence is emitted
  // while keeping every span a contiguous slice whose exact join equals rawProse.
  const merged: string[] = [];
  let pendingPrefix = "";
  for (const span of rawSpans) {
    if (span.trim().length === 0) {
      if (merged.length > 0) {
        merged[merged.length - 1] = `${merged[merged.length - 1]}${span}`;
      } else {
        pendingPrefix = `${pendingPrefix}${span}`;
      }
      continue;
    }
    if (pendingPrefix.length > 0) {
      merged.push(`${pendingPrefix}${span}`);
      pendingPrefix = "";
    } else {
      merged.push(span);
    }
  }
  if (pendingPrefix.length > 0 && merged.length > 0) {
    merged[merged.length - 1] = `${merged[merged.length - 1]}${pendingPrefix}`;
  }

  return merged;
}

function splitProseToSentences(rawProse: string): SnapshotSentence[] {
  const spans = extractProseSentenceSpans(rawProse);
  return spans.map((text, pos) => ({
    id: null,
    text,
    order: pos,
    sourceIdeaIds: [],
    authoredBy: "student",
  }));
}

function computeSectionTextHash(sentences: readonly SnapshotSentence[]): string {
  return hashSectionSavedText(sentences.map((s) => s.text).join(" "));
}

function hasAnySentence(sections: readonly SnapshotSection[]): boolean {
  for (const sec of sections) {
    if (sec.sentences.length > 0) return true;
  }
  return false;
}

function isLegacyContentKey(fieldKey: string): boolean {
  if (fieldKey === LOOP_SESSION_KEY) return true;
  if (!fieldKey.startsWith("draft:")) return false;
  if (fieldKey.endsWith(":wip")) return false;
  if (fieldKey.endsWith(":sentences")) {
    return fieldKey.slice("draft:".length, -":sentences".length).length > 0;
  }
  return fieldKey.slice("draft:".length).length > 0;
}

function collectLegacyContentRows(
  rows: readonly SnapshotAutosaveRow[],
): SnapshotAutosaveRow[] {
  return rows.filter(
    (row) =>
      typeof row.field_key === "string" &&
      isLegacyContentKey(row.field_key) &&
      typeof row.draft_text === "string" &&
      row.draft_text.trim().length > 0,
  );
}

function hasRevisionsRow(rows: readonly SnapshotAutosaveRow[]): boolean {
  for (const row of rows) {
    if (typeof row.field_key === "string" && row.field_key === SHARED_DOCUMENT_REVISIONS_KEY) {
      return true;
    }
  }
  return false;
}

function collectLegacyRowKeys(
  rows: readonly SnapshotAutosaveRow[],
  hasSentenceTableRows: boolean,
): string[] {
  const seen = new Set<string>();
  for (const row of rows) {
    seen.add(row.field_key);
  }
  if (hasSentenceTableRows) {
    seen.add(SENTENCE_TABLE_KEY);
  }
  return [...seen].sort();
}

function parseSkeletonSnapshot(
  paperId: string,
  userId: string,
  rawText: string | null | undefined,
): PaperSnapshotContent {
  if (typeof rawText !== "string" || rawText.trim().length === 0) {
    return makeUnavailableSnapshot(paperId, userId);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return makeUnavailableSnapshot(paperId, userId);
  }

  if (!isPlainRecord(parsed)) {
    return makeUnavailableSnapshot(paperId, userId);
  }

  if (
    parsed.v !== 1 ||
    typeof parsed.version !== "number" ||
    !Number.isFinite(parsed.version) ||
    !Array.isArray(parsed.sections)
  ) {
    return makeUnavailableSnapshot(paperId, userId);
  }

  const rawSections: Array<{
    raw: Record<string, unknown>;
    id: string;
    sortKey: number;
    arrayPos: number;
  }> = [];

  for (let pos = 0; pos < parsed.sections.length; pos += 1) {
    const entry = parsed.sections[pos];
    if (!isPlainRecord(entry)) {
      return makeUnavailableSnapshot(paperId, userId);
    }
    if (typeof entry.id !== "string" || entry.id.trim().length === 0) {
      return makeUnavailableSnapshot(paperId, userId);
    }

    if (entry.sentences !== undefined && entry.sentences !== null) {
      if (!Array.isArray(entry.sentences)) {
        return makeUnavailableSnapshot(paperId, userId);
      }
      for (const rawSent of entry.sentences) {
        if (!isPlainRecord(rawSent) || typeof rawSent.text !== "string") {
          return makeUnavailableSnapshot(paperId, userId);
        }
      }
    }

    if (entry.notes !== undefined && entry.notes !== null) {
      if (!Array.isArray(entry.notes)) {
        return makeUnavailableSnapshot(paperId, userId);
      }
      for (const rawNote of entry.notes) {
        if (!isPlainRecord(rawNote) || typeof rawNote.text !== "string") {
          return makeUnavailableSnapshot(paperId, userId);
        }
      }
    }

    const sortKey =
      typeof entry.order === "number" && Number.isFinite(entry.order) ? entry.order : pos;
    rawSections.push({
      raw: entry,
      id: entry.id.trim(),
      sortKey,
      arrayPos: pos,
    });
  }

  rawSections.sort((a, b) => a.sortKey - b.sortKey || a.arrayPos - b.arrayPos);

  const sections: SnapshotSection[] = rawSections.map((item, sortedPos) => {
    const raw = item.raw;
    let sentences: SnapshotSentence[];

    if (Array.isArray(raw.sentences)) {
      const ordered = raw.sentences
        .map((s, sPos) => {
          const rec = s as Record<string, unknown>;
          const sortKey =
            typeof rec.order === "number" && Number.isFinite(rec.order) ? rec.order : sPos;
          return { rec, sortKey, sPos };
        })
        .sort((a, b) => a.sortKey - b.sortKey || a.sPos - b.sPos);

      sentences = [];
      for (const entry of ordered) {
        const text = entry.rec.text as string;
        if (text.trim().length === 0) continue;
        const rawId = entry.rec.id;
        const id = typeof rawId === "string" && rawId.trim().length > 0 ? rawId.trim() : null;
        sentences.push({
          id,
          text,
          order: sentences.length,
          sourceIdeaIds: normalizeIdeaIds(entry.rec.sourceIdeaIds),
          authoredBy: "student",
        });
      }
    } else if (typeof raw.prose === "string" && raw.prose.trim().length > 0) {
      sentences = splitProseToSentences(raw.prose);
    } else {
      sentences = [];
    }

    const notes: SnapshotNote[] = [];
    if (Array.isArray(raw.notes)) {
      for (const rawNote of raw.notes) {
        const rec = rawNote as Record<string, unknown>;
        const text = rec.text as string;
        if (text.trim().length === 0) continue;
        const rawId = rec.id;
        const id = typeof rawId === "string" && rawId.trim().length > 0 ? rawId.trim() : null;
        const note: SnapshotNote = {
          id,
          text,
          addressed: rec.addressed === true,
        };
        if (rec.tone === "idea" || rec.tone === "direction") {
          note.tone = rec.tone;
        }
        notes.push(note);
      }
    }

    return {
      id: item.id,
      title: typeof raw.title === "string" ? raw.title : null,
      role: typeof raw.role === "string" ? raw.role : null,
      order: sortedPos,
      status: typeof raw.status === "string" ? raw.status : null,
      sentences,
      notes,
      textHash: computeSectionTextHash(sentences),
    };
  });

  const updatedAt =
    typeof parsed.updatedAt === "string" && parsed.updatedAt.trim().length > 0
      ? parsed.updatedAt.trim()
      : null;
  const updatedBy =
    parsed.updatedBy === "student" || parsed.updatedBy === "pau" ? parsed.updatedBy : null;
  const title =
    typeof parsed.title === "string" && parsed.title.trim().length > 0 ? parsed.title.trim() : null;

  return {
    contractVersion: PAPER_SNAPSHOT_CONTRACT_VERSION,
    paperId,
    userId,
    status: hasAnySentence(sections) ? "ok" : "empty",
    source: buildSource("skeleton", parsed.version, updatedAt, updatedBy),
    title,
    sections,
  };
}

function newestLegacyUpdatedAt(rows: readonly SnapshotAutosaveRow[]): string | null {
  let bestMs = -Infinity;
  let bestRaw: string | null = null;
  for (const row of rows) {
    if (typeof row.updated_at !== "string") continue;
    const trimmed = row.updated_at.trim();
    if (!trimmed || !ISO_TIMESTAMP_RE.test(trimmed)) continue;
    const ms = Date.parse(trimmed);
    if (!Number.isFinite(ms)) continue;
    if (ms > bestMs || (ms === bestMs && (bestRaw === null || trimmed > bestRaw))) {
      bestMs = ms;
      bestRaw = trimmed;
    }
  }
  return bestRaw;
}

function groupTableSentencesBySection(
  rows: readonly SnapshotSentenceTableRow[] | null | undefined,
): Map<string, SnapshotSentence[]> {
  const rawBySection = new Map<
    string,
    Array<{ row: SnapshotSentenceTableRow; text: string; sortKey: number; arrayPos: number }>
  >();

  if (!Array.isArray(rows)) return new Map();

  for (let pos = 0; pos < rows.length; pos += 1) {
    const row = rows[pos];
    if (!row || typeof row.section_key !== "string") continue;
    const secKey = row.section_key.trim();
    if (!secKey || typeof row.sentence_text !== "string") continue;
    const text = row.sentence_text;
    if (text.trim().length === 0) continue;
    const sortKey =
      typeof row.position === "number" && Number.isFinite(row.position) ? row.position : pos;
    const bucket = rawBySection.get(secKey);
    const item = { row, text, sortKey, arrayPos: pos };
    if (bucket) {
      bucket.push(item);
    } else {
      rawBySection.set(secKey, [item]);
    }
  }

  const out = new Map<string, SnapshotSentence[]>();
  for (const [secKey, list] of rawBySection.entries()) {
    list.sort((a, b) => a.sortKey - b.sortKey || a.arrayPos - b.arrayPos);
    out.set(
      secKey,
      list.map((item, pos) => ({
        id:
          typeof item.row.sentence_id === "string" && item.row.sentence_id.trim().length > 0
            ? item.row.sentence_id.trim()
            : null,
        text: item.text,
        order: pos,
        sourceIdeaIds: normalizeIdeaIds(item.row.source_idea_ids),
        authoredBy: "student",
      })),
    );
  }
  return out;
}

function parseLegacySentenceStore(rawText: string | null | undefined): SnapshotSentence[] {
  if (typeof rawText !== "string" || rawText.trim().length === 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return [];
  }
  if (!isPlainRecord(parsed) || parsed.v !== 1 || !Array.isArray(parsed.sentences)) {
    return [];
  }

  const ordered: Array<{ rec: Record<string, unknown>; text: string; sortKey: number; pos: number }> =
    [];
  for (let pos = 0; pos < parsed.sentences.length; pos += 1) {
    const item = parsed.sentences[pos];
    if (!isPlainRecord(item) || typeof item.text !== "string") continue;
    const text = item.text;
    if (text.trim().length === 0) continue;
    const sortKey =
      typeof item.order === "number" && Number.isFinite(item.order) ? item.order : pos;
    ordered.push({ rec: item, text, sortKey, pos });
  }
  ordered.sort((a, b) => a.sortKey - b.sortKey || a.pos - b.pos);

  return ordered.map((item, pos) => ({
    id:
      typeof item.rec.id === "string" && item.rec.id.trim().length > 0
        ? item.rec.id.trim()
        : null,
    text: item.text,
    order: pos,
    sourceIdeaIds: normalizeIdeaIds(item.rec.sourceIdeaIds),
    authoredBy: "student",
  }));
}

function buildVerifiedLegacySnapshot(input: {
  paperId: string;
  userId: string;
  legacyRows: readonly SnapshotAutosaveRow[];
  sentenceTableRows: readonly SnapshotSentenceTableRow[] | null | undefined;
}): PaperSnapshotContent {
  const { paperId, userId, legacyRows, sentenceTableRows } = input;
  const loopRow = legacyRows.filter((row) => row.field_key === LOOP_SESSION_KEY)[0] ?? null;

  let loopSections: unknown[] = [];
  if (loopRow && typeof loopRow.draft_text === "string" && loopRow.draft_text.trim().length > 0) {
    let parsedLoop: unknown;
    try {
      parsedLoop = JSON.parse(loopRow.draft_text);
    } catch {
      return makeUnavailableSnapshot(paperId, userId);
    }
    if (!isPlainRecord(parsedLoop)) {
      return makeUnavailableSnapshot(paperId, userId);
    }
    if (parsedLoop.sections !== undefined && !Array.isArray(parsedLoop.sections)) {
      return makeUnavailableSnapshot(paperId, userId);
    }
    loopSections = Array.isArray(parsedLoop.sections) ? parsedLoop.sections : [];
  }

  const tableSentencesBySection = groupTableSentencesBySection(sentenceTableRows);
  const draftProseBySection = new Map<string, string>();
  const storeSentencesBySection = new Map<string, SnapshotSentence[]>();

  for (const row of legacyRows) {
    if (!row.field_key.startsWith("draft:") || row.field_key.endsWith(":wip")) continue;
    if (row.field_key.endsWith(":sentences")) {
      const secKey = row.field_key.slice("draft:".length, -":sentences".length);
      if (!secKey) continue;
      const parsedSentences = parseLegacySentenceStore(row.draft_text);
      if (parsedSentences.length > 0) {
        storeSentencesBySection.set(secKey, parsedSentences);
      }
      continue;
    }
    const secKey = row.field_key.slice("draft:".length);
    if (!secKey || typeof row.draft_text !== "string" || row.draft_text.trim().length === 0) {
      continue;
    }
    draftProseBySection.set(secKey, row.draft_text);
  }

  function resolveLegacySectionSentences(sectionId: string): SnapshotSentence[] {
    const fromTable = tableSentencesBySection.get(sectionId);
    if (fromTable && fromTable.length > 0) return fromTable;

    const fromStore = storeSentencesBySection.get(sectionId);
    if (fromStore && fromStore.length > 0) return fromStore;

    const prose = draftProseBySection.get(sectionId);
    if (prose) return splitProseToSentences(prose);

    return [];
  }

  const sections: SnapshotSection[] = [];
  const seen = new Set<string>();

  for (const rawItem of loopSections) {
    if (!isPlainRecord(rawItem)) continue;
    const id = typeof rawItem.key === "string" ? rawItem.key.trim() : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const title =
      typeof rawItem.skeletonTitle === "string"
        ? rawItem.skeletonTitle
        : typeof rawItem.title === "string"
          ? rawItem.title
          : null;
    const rawRole = rawItem[LEGACY_ROLE_PROP];
    const role = typeof rawRole === "string" ? rawRole : null;
    const status = typeof rawItem.status === "string" ? rawItem.status : null;

    const lockedNotes = Array.isArray(rawItem.lockedNotes)
      ? rawItem.lockedNotes.filter(
          (n): n is string => typeof n === "string" && n.trim().length > 0,
        )
      : [];
    const ideas = Array.isArray(rawItem.ideas)
      ? rawItem.ideas.filter((n): n is string => typeof n === "string" && n.trim().length > 0)
      : [];
    const noteTexts = lockedNotes.length > 0 ? lockedNotes : ideas;
    const notes: SnapshotNote[] = noteTexts.map((text) => ({
      id: null,
      text,
      addressed: false,
    }));

    const sentences = resolveLegacySectionSentences(id);

    sections.push({
      id,
      title,
      role,
      order: sections.length,
      status,
      sentences,
      notes,
      textHash: computeSectionTextHash(sentences),
    });
  }

  const extraSectionKeys = new Set<string>();
  for (const key of draftProseBySection.keys()) {
    if (!seen.has(key)) extraSectionKeys.add(key);
  }
  for (const key of storeSentencesBySection.keys()) {
    if (!seen.has(key)) extraSectionKeys.add(key);
  }
  for (const key of tableSentencesBySection.keys()) {
    if (!seen.has(key)) extraSectionKeys.add(key);
  }

  for (const key of [...extraSectionKeys].sort()) {
    const sentences = resolveLegacySectionSentences(key);
    if (sentences.length === 0) continue;
    seen.add(key);
    sections.push({
      id: key,
      title: null,
      role: null,
      order: sections.length,
      status: null,
      sentences,
      notes: [],
      textHash: computeSectionTextHash(sentences),
    });
  }

  return {
    contractVersion: PAPER_SNAPSHOT_CONTRACT_VERSION,
    paperId,
    userId,
    status: hasAnySentence(sections) ? "ok" : "empty",
    source: buildSource("legacy_fallback", null, newestLegacyUpdatedAt(legacyRows), "legacy"),
    title: null,
    sections,
  };
}

export function buildPaperSnapshotContent(input: {
  paperId: string;
  userId: string;
  autosaveRows: readonly SnapshotAutosaveRow[];
  sentenceTableRows: readonly SnapshotSentenceTableRow[] | null;
  verifyLegacy?: LegacyVerification;
}): PaperSnapshotContent {
  const { paperId, userId, autosaveRows, sentenceTableRows } = input;
  const sharedRow =
    autosaveRows.filter((row) => row.field_key === SHARED_DOCUMENT_KEY)[0] ?? null;

  if (sharedRow) {
    return parseSkeletonSnapshot(paperId, userId, sharedRow.draft_text);
  }

  if (hasRevisionsRow(autosaveRows)) {
    return makeUnavailableSnapshot(paperId, userId);
  }

  const legacyRows = collectLegacyContentRows(autosaveRows);
  const hasSentenceTableRows = Array.isArray(sentenceTableRows) && sentenceTableRows.length > 0;

  if (legacyRows.length === 0 && !hasSentenceTableRows) {
    if (sentenceTableRows === null) {
      return makeUnavailableSnapshot(paperId, userId);
    }
    return makeNotStartedSnapshot(paperId, userId);
  }

  const verifyLegacy = input.verifyLegacy ?? UNVERIFIED_LEGACY;
  const verdict = verifyLegacy({
    paperId,
    userId,
    legacyRowKeys: collectLegacyRowKeys(legacyRows, hasSentenceTableRows),
  });

  if (verdict !== "verified") {
    return makeUnavailableSnapshot(paperId, userId);
  }

  return buildVerifiedLegacySnapshot({
    paperId,
    userId,
    legacyRows,
    sentenceTableRows,
  });
}

export async function loadPaperSnapshotContent(
  supabase: SupabaseClient,
  input: {
    paperId: string;
    userId: string;
    verifyLegacy?: LegacyVerification;
  },
): Promise<PaperSnapshotContentResult> {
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

  let autosaveRows: SnapshotAutosaveRow[];
  try {
    const { data, error } = await supabase
      .from("paper_autosaves")
      .select("field_key, draft_text, updated_at")
      .eq("paper_id", paperId)
      .eq("user_id", userId);
    if (error) {
      return { found: true, snapshot: makeUnavailableSnapshot(paperId, userId) };
    }
    autosaveRows = (data ?? []) as SnapshotAutosaveRow[];
  } catch {
    return { found: true, snapshot: makeUnavailableSnapshot(paperId, userId) };
  }

  const sharedRow =
    autosaveRows.filter((row) => row.field_key === SHARED_DOCUMENT_KEY)[0] ?? null;

  if (sharedRow) {
    return {
      found: true,
      snapshot: buildPaperSnapshotContent({
        paperId,
        userId,
        autosaveRows,
        sentenceTableRows: null,
      }),
    };
  }

  if (hasRevisionsRow(autosaveRows)) {
    return {
      found: true,
      snapshot: makeUnavailableSnapshot(paperId, userId),
    };
  }

  let sentenceTableRows: SnapshotSentenceTableRow[];
  try {
    const { data, error } = await supabase
      .from("paper_draft_sentences")
      .select("section_key, sentence_id, position, sentence_text, source_idea_ids")
      .eq("paper_id", paperId)
      .eq("user_id", userId)
      .order("position", { ascending: true });
    if (error) {
      return { found: true, snapshot: makeUnavailableSnapshot(paperId, userId) };
    }
    sentenceTableRows = (data ?? []) as SnapshotSentenceTableRow[];
  } catch {
    return { found: true, snapshot: makeUnavailableSnapshot(paperId, userId) };
  }

  return {
    found: true,
    snapshot: buildPaperSnapshotContent({
      paperId,
      userId,
      autosaveRows,
      sentenceTableRows,
      verifyLegacy: input.verifyLegacy,
    }),
  };
}
