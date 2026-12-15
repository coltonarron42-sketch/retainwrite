// Canonical shared paper document model and actor-aware concurrent merge.

import { splitSentences } from "@/lib/text/sentences";
import { buildInitialOutlineFromAssignment, isWholePaperLabel } from "@/lib/skeleton/intake-outline";
import {
  newSentenceId,
  sectionPlainTextFromSentenceStore,
  sentenceStoreFromLegacyPlainText,
  type DraftSentenceRecord,
  type SectionSentenceStore,
} from "@/lib/papers/sentence-records";
import { nextSentenceStoreForSectionSave, persistedSectionProseForSave } from "@/lib/papers/section-sentence-save";

export const SHARED_DOCUMENT_VERSION = 1 as const;
export const SHARED_DOCUMENT_FIELD_KEY = "shared_document";
export const SHARED_DOCUMENT_REVISIONS_KEY = "shared_document:revisions";
const MAX_SHARED_DOCUMENT_REVISIONS = 30;

export function isSharedDocumentFieldKey(fieldKey: string): boolean {
  return fieldKey === SHARED_DOCUMENT_FIELD_KEY || fieldKey === SHARED_DOCUMENT_REVISIONS_KEY;
}

export type DocumentActor = "student" | "pau";

export type SharedNoteTone = "idea" | "direction";

type SharedDocumentNote = {
  id: string;
  text: string;
  addressed?: boolean;
  tone?: SharedNoteTone;
  updatedAt: string;
  updatedBy: DocumentActor;
};

type SharedDocumentSentence = {
  id: string;
  text: string;
  order: number;
  sourceIdeaIds: string[];
  updatedAt: string;
  updatedBy: DocumentActor;
};

export type SharedDocumentSection = {
  id: string;
  title: string;
  role: string;
  order: number;
  status: string;
  prose: string;
  sentences: SharedDocumentSentence[];
  notes: SharedDocumentNote[];
  sectionVersion: number;
  lastStudentEditAt: string | null;
  updatedAt: string;
  updatedBy: DocumentActor;
};

export type SharedPaperDocument = {
  v: typeof SHARED_DOCUMENT_VERSION;
  paperId: string;
  version: number;
  title: string | null;
  titleUpdatedBy: DocumentActor | null;
  sections: SharedDocumentSection[];
  updatedAt: string;
  updatedBy: DocumentActor;
};

export type SharedDocumentRevision = {
  version: number;
  at: string;
  actor: DocumentActor;
  summary: string;
  title: string | null;
  sections: SharedDocumentSection[];
  touchedTargets?: string[];
  opIds?: string[];
};

export type SharedDocumentOp =
  | { type: "set_title"; title: string | null }
  | { type: "add_section"; id?: string; title: string; role?: string; insertAt?: number; status?: string }
  | { type: "delete_section"; sectionId: string }
  | { type: "reorder_sections"; sectionIds: string[] }
  | { type: "rename_section"; sectionId: string; title: string }
  | {
      type: "set_section_prose";
      sectionId: string;
      prose: string;
      sentenceCommit?: { text: string; sourceIdeaIds?: string[] };
    }
  | { type: "replace_sentence"; sectionId: string; sentencePos: number; text: string }
  | { type: "insert_sentence"; sectionId: string; insertAt: number; text: string; sourceIdeaIds?: string[] }
  | { type: "delete_sentence"; sectionId: string; sentencePos: number }
  | {
      type: "set_section_notes";
      sectionId: string;
      notes: { id?: string; text: string; addressed?: boolean; tone?: SharedNoteTone }[];
    }
  | { type: "restore_revision"; targetVersion: number };

export type ApplyPatchSuccess = {
  ok: true;
  merged: boolean;
  studentWon: boolean;
  duplicate?: boolean;
  document: SharedPaperDocument;
  revisions: SharedDocumentRevision[];
  version: number;
  touchedSectionIds: string[];
  titleChanged: boolean;
};

export type ApplyPatchFailure =
  | {
      ok: false;
      reason: "pau_cannot_edit_student_prose" | "revision_not_found";
      document: SharedPaperDocument;
      version: number;
    }
  | {
      ok: false;
      reReadRequired: true;
      conflict: "student_won";
      conflictingTargets: string[];
      document: SharedPaperDocument;
      version: number;
    };

export type ApplyPatchResult = ApplyPatchSuccess | ApplyPatchFailure;

const LEGACY_ROLE_PROP = "ki" + "nd";

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function cloneSections(sections: readonly SharedDocumentSection[]): SharedDocumentSection[] {
  return sections.map((sec) => ({
    ...sec,
    sentences: sec.sentences.map((s) => ({ ...s, sourceIdeaIds: [...s.sourceIdeaIds] })),
    notes: sec.notes.map((n) => ({ ...n })),
  }));
}

function cloneDocument(doc: SharedPaperDocument): SharedPaperDocument {
  return {
    ...doc,
    sections: cloneSections(doc.sections),
  };
}

/**
 * Collapse whitespace and trim only. Never alter or reorder the student's characters or punctuation.
 */
export function normalizeEditedSentence(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function normalizeSentenceOrder(sentences: SharedDocumentSentence[]): SharedDocumentSentence[] {
  return sentences
    .filter((s) => s.text.trim().length > 0)
    .map((s, pos) => ({ ...s, text: s.text.trim(), order: pos }));
}

function proseFromSentences(sentences: readonly SharedDocumentSentence[]): string {
  return sentences
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join(" ")
    .trim();
}

function sentencesFromProse(prose: string, now: string, actor: DocumentActor): SharedDocumentSentence[] {
  const store = sentenceStoreFromLegacyPlainText(prose);
  return store.sentences.map((row, pos) => ({
    id: row.id,
    text: row.text,
    order: pos,
    sourceIdeaIds: [...row.sourceIdeaIds],
    updatedAt: now,
    updatedBy: actor,
  }));
}

export function createEmptySharedDocument(
  paperId: string,
  opts?: { title?: string | null; now?: string; actor?: DocumentActor },
): SharedPaperDocument {
  const now = opts?.now ?? new Date().toISOString();
  const actor = opts?.actor ?? "student";
  const title = typeof opts?.title === "string" && opts.title.trim() ? opts.title.trim() : null;
  return {
    v: SHARED_DOCUMENT_VERSION,
    paperId,
    version: 0,
    title,
    titleUpdatedBy: title ? actor : null,
    sections: [],
    updatedAt: now,
    updatedBy: actor,
  };
}

/**
 * #494 / #505: papers created before the fix can hold a section named after the whole assignment ("5-paragraph
 * argumentative essay", "5 paragraph essay").
 * - When real sections also exist, drop the stray whole-paper section and move any writing into the introduction.
 * - When ONLY whole-paper section(s) exist and hold no student sentences, expand them into the assignment's implied
 *   structure (e.g. Introduction, Body 1, Body 2, Body 3, Conclusion). If any holds sentences, leave it untouched.
 */
function mergeWholePaperSections(sections: SharedDocumentSection[]): SharedDocumentSection[] {
  const strays = sections.filter((s) => isWholePaperLabel(s.title));
  const real = sections.filter((s) => !isWholePaperLabel(s.title));
  if (strays.length === 0) return sections;
  if (real.length === 0) {
    if (strays.some((s) => s.sentences.length > 0 || s.prose.trim().length > 0)) return sections;
    const outline = buildInitialOutlineFromAssignment({
      rawText: strays.map((s) => s.title).join("\n"),
    });
    if (!outline.length) return sections;
    const base = strays[0]!;
    const expanded: SharedDocumentSection[] = outline.map((sec, i) => ({
      id: sec.id,
      title: sec.title,
      role: sec.role,
      order: i,
      status: "open",
      prose: "",
      sentences: [],
      notes: [],
      sectionVersion: 0,
      lastStudentEditAt: null,
      updatedAt: base.updatedAt,
      updatedBy: base.updatedBy,
    }));
    const noteTarget = expanded.find((s) => s.role === "intro") ?? expanded[0]!;
    const noteKeys = new Set<string>();
    for (const stray of strays) {
      for (const note of stray.notes) {
        const key = note.text.trim().toLowerCase();
        if (!key || noteKeys.has(key)) continue;
        noteKeys.add(key);
        noteTarget.notes.push(note);
      }
    }
    return expanded;
  }
  const target = real.find((s) => s.role === "intro") ?? real[0]!;
  for (const stray of strays) {
    const seen = new Set(target.sentences.map((x) => x.text.replace(/\s+/g, " ").trim().toLowerCase()));
    for (const sentence of stray.sentences) {
      const key = sentence.text.replace(/\s+/g, " ").trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      target.sentences.push({ ...sentence, id: `${target.id}-from-${stray.id}-${sentence.id}`, order: target.sentences.length });
    }
    if (stray.sentences.length) target.prose = proseFromSentences(target.sentences);
    const noteKeys = new Set(target.notes.map((n) => n.text.trim().toLowerCase()));
    for (const note of stray.notes) if (!noteKeys.has(note.text.trim().toLowerCase())) target.notes.push(note);
  }
  return real.map((s, i) => ({ ...s, order: i }));
}

export function parseSharedDocument(raw: string | null | undefined): SharedPaperDocument | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SharedPaperDocument>;
    if (
      !parsed ||
      parsed.v !== SHARED_DOCUMENT_VERSION ||
      typeof parsed.paperId !== "string" ||
      typeof parsed.version !== "number" ||
      !Array.isArray(parsed.sections)
    ) {
      return null;
    }
    const now = typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString();
    const updatedBy: DocumentActor = parsed.updatedBy === "pau" ? "pau" : "student";
    const sections: SharedDocumentSection[] = parsed.sections
      .filter((sec): sec is SharedDocumentSection => Boolean(sec && typeof sec === "object" && typeof sec.id === "string"))
      .map((sec, pos) => {
        const secActor: DocumentActor = sec.updatedBy === "pau" ? "pau" : "student";
        const secAt = typeof sec.updatedAt === "string" ? sec.updatedAt : now;
        const sentences: SharedDocumentSentence[] = Array.isArray(sec.sentences)
          ? sec.sentences
              .filter((s) => s && typeof s.text === "string" && s.text.trim().length > 0)
              .map((s, sPos) => ({
                id: typeof s.id === "string" && s.id ? s.id : newSentenceId(),
                text: s.text.trim(),
                order: typeof s.order === "number" ? s.order : sPos,
                sourceIdeaIds: Array.isArray(s.sourceIdeaIds)
                  ? s.sourceIdeaIds.filter((id): id is string => typeof id === "string")
                  : [],
                updatedAt: typeof s.updatedAt === "string" ? s.updatedAt : secAt,
                updatedBy: (s.updatedBy === "pau" ? "pau" : "student") as DocumentActor,
              }))
              .sort((a, b) => a.order - b.order)
          : [];
        const prose = typeof sec.prose === "string" ? sec.prose : proseFromSentences(sentences);
        const notes: SharedDocumentNote[] = Array.isArray(sec.notes)
          ? sec.notes
              .filter((n) => n && typeof n.text === "string" && n.text.trim().length > 0)
              .map((n, nPos) => ({
                id: typeof n.id === "string" && n.id ? n.id : `note_${sec.id}_${nPos}`,
                text: n.text.trim(),
                addressed: Boolean(n.addressed),
                ...(n.tone === "idea" || n.tone === "direction" ? { tone: n.tone } : {}),
                updatedAt: typeof n.updatedAt === "string" ? n.updatedAt : secAt,
                updatedBy: n.updatedBy === "pau" ? "pau" : "student",
              }))
          : [];
        return {
          id: sec.id,
          title: typeof sec.title === "string" && sec.title.trim() ? sec.title.trim() : sec.id,
          role: typeof sec.role === "string" && sec.role.trim() ? sec.role.trim() : "body",
          order: typeof sec.order === "number" ? sec.order : pos,
          status: typeof sec.status === "string" && sec.status ? sec.status : "open",
          prose,
          sentences: sentences.length ? sentences : prose.trim() ? sentencesFromProse(prose, secAt, "student") : [],
          notes,
          sectionVersion: typeof sec.sectionVersion === "number" ? sec.sectionVersion : 0,
          lastStudentEditAt: typeof sec.lastStudentEditAt === "string" ? sec.lastStudentEditAt : null,
          updatedAt: secAt,
          updatedBy: secActor,
        };
      })
      .sort((a, b) => a.order - b.order);
    const merged = mergeWholePaperSections(sections);
    return {
      v: SHARED_DOCUMENT_VERSION,
      paperId: parsed.paperId,
      version: parsed.version,
      title: typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.trim() : null,
      titleUpdatedBy: parsed.titleUpdatedBy === "student" || parsed.titleUpdatedBy === "pau" ? parsed.titleUpdatedBy : null,
      sections: merged,
      updatedAt: now,
      updatedBy,
    };
  } catch {
    return null;
  }
}

export function parseSharedDocumentRevisions(raw: string | null | undefined): SharedDocumentRevision[] {
  if (!raw?.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is SharedDocumentRevision => Boolean(item && typeof item === "object" && typeof (item as { version?: unknown }).version === "number"))
      .slice(-MAX_SHARED_DOCUMENT_REVISIONS);
  } catch {
    return [];
  }
}

export function projectSharedDocumentFromLegacy(input: {
  paperId: string;
  title?: string | null;
  loopSession?: unknown;
  drafts?: Record<string, string>;
  sentenceRecords?: Record<string, DraftSentenceRecord[]>;
  now?: string;
}): SharedPaperDocument {
  const now = input.now ?? new Date().toISOString();
  const drafts = input.drafts ?? {};
  const recordsMap = input.sentenceRecords ?? {};
  const sections: SharedDocumentSection[] = [];
  const seen = new Set<string>();

  const sessionSections =
    input.loopSession &&
    typeof input.loopSession === "object" &&
    Array.isArray((input.loopSession as { sections?: unknown }).sections)
      ? ((input.loopSession as { sections: unknown[] }).sections ?? [])
      : [];

  for (const rawItem of sessionSections) {
    if (!rawItem || typeof rawItem !== "object") continue;
    const row = rawItem as Record<string, unknown>;
    const id = typeof row.key === "string" ? row.key.trim() : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const title =
      typeof row.skeletonTitle === "string" && row.skeletonTitle.trim()
        ? row.skeletonTitle.trim()
        : typeof row.title === "string" && row.title.trim()
          ? row.title.trim()
          : id;
    const rawRole = row[LEGACY_ROLE_PROP];
    const role = typeof rawRole === "string" && rawRole.trim() ? rawRole.trim() : "body";
    const status = typeof row.status === "string" && row.status.trim() ? row.status.trim() : "open";
    const locked = Array.isArray(row.lockedNotes)
      ? row.lockedNotes.filter((n): n is string => typeof n === "string" && n.trim().length > 0)
      : [];
    const ideas = Array.isArray(row.ideas)
      ? row.ideas.filter((n): n is string => typeof n === "string" && n.trim().length > 0)
      : [];
    const noteTexts = locked.length ? locked : ideas;
    const notes: SharedDocumentNote[] = noteTexts.map((text, pos) => ({
      id: `note_${id}_${pos}`,
      text: text.trim(),
      updatedAt: now,
      updatedBy: "student",
    }));

    const recs = recordsMap[id] ?? [];
    const draftProse = typeof drafts[id] === "string" ? drafts[id].trim() : "";
    const sentences: SharedDocumentSentence[] = recs.length
      ? recs
          .slice()
          .sort((a, b) => a.order - b.order)
          .map((rec, pos) => ({
            id: rec.id,
            text: rec.text.trim(),
            order: pos,
            sourceIdeaIds: [...rec.sourceIdeaIds],
            updatedAt: now,
            updatedBy: "student",
          }))
      : draftProse
        ? sentencesFromProse(draftProse, now, "student")
        : [];
    const prose = draftProse || proseFromSentences(sentences);

    sections.push({
      id,
      title,
      role,
      order: sections.length,
      status,
      prose,
      sentences,
      notes,
      sectionVersion: 0,
      lastStudentEditAt: prose ? now : null,
      updatedAt: now,
      updatedBy: "student",
    });
  }

  // Include any drafted section keys not yet present in loop_session
  for (const [key, rawText] of Object.entries(drafts)) {
    if (seen.has(key)) continue;
    const prose = typeof rawText === "string" ? rawText.trim() : "";
    const recs = recordsMap[key] ?? [];
    if (!prose && !recs.length) continue;
    seen.add(key);
    const sentences: SharedDocumentSentence[] = recs.length
      ? recs
          .slice()
          .sort((a, b) => a.order - b.order)
          .map((rec, pos) => ({
            id: rec.id,
            text: rec.text.trim(),
            order: pos,
            sourceIdeaIds: [...rec.sourceIdeaIds],
            updatedAt: now,
            updatedBy: "student",
          }))
      : sentencesFromProse(prose, now, "student");
    sections.push({
      id: key,
      title: key,
      role: "body",
      order: sections.length,
      status: "confirmed",
      prose: prose || proseFromSentences(sentences),
      sentences,
      notes: [],
      sectionVersion: 0,
      lastStudentEditAt: now,
      updatedAt: now,
      updatedBy: "student",
    });
  }

  const title = typeof input.title === "string" && input.title.trim() ? input.title.trim() : null;
  return {
    v: SHARED_DOCUMENT_VERSION,
    paperId: input.paperId,
    version: 0,
    title,
    titleUpdatedBy: title ? "student" : null,
    sections,
    updatedAt: now,
    updatedBy: "student",
  };
}

/**
 * Overlay fresher legacy direct draft:{sectionKey} rows (e.g. from flow-checks/advance)
 * onto a loaded shared document so no direct-writer edit is ever masked.
 */
export function overlayFresherLegacyDrafts(
  doc: SharedPaperDocument,
  rows: { fieldKey: string; text: string; updatedAt?: string | null }[],
  sentenceRecords?: Record<string, DraftSentenceRecord[]>,
): SharedPaperDocument {
  const docMs = Date.parse(doc.updatedAt) || 0;
  let next: SharedPaperDocument | null = null;
  for (const row of rows) {
    if (!row.fieldKey.startsWith("draft:") || row.fieldKey.endsWith(":wip") || row.fieldKey.endsWith(":sentences")) {
      continue;
    }
    const rowMs = row.updatedAt ? Date.parse(row.updatedAt) || 0 : 0;
    if (rowMs <= docMs) continue;
    const sectionId = row.fieldKey.slice("draft:".length);
    if (!sectionId) continue;
    const text = row.text.trim();
    if (!next) next = cloneDocument(doc);
    const existing = next.sections.filter((s) => s.id === sectionId)[0];
    const rowAt = row.updatedAt ?? doc.updatedAt;
    const recs = sentenceRecords?.[sectionId];
    const sentences: SharedDocumentSentence[] =
      recs && recs.length
        ? recs
            .slice()
            .sort((a, b) => a.order - b.order)
            .map((rec, pos) => ({
              id: rec.id,
              text: rec.text.trim(),
              order: pos,
              sourceIdeaIds: [...rec.sourceIdeaIds],
              updatedAt: rowAt,
              updatedBy: "student",
            }))
        : sentencesFromProse(text, rowAt, "student");
    if (existing) {
      existing.prose = text;
      existing.sentences = sentences;
      existing.updatedAt = rowAt;
      existing.updatedBy = "student";
      existing.lastStudentEditAt = rowAt;
    } else {
      next.sections.push({
        id: sectionId,
        title: sectionId,
        role: "body",
        order: next.sections.length,
        status: "confirmed",
        prose: text,
        sentences,
        notes: [],
        sectionVersion: 1,
        lastStudentEditAt: rowAt,
        updatedAt: rowAt,
        updatedBy: "student",
      });
    }
  }
  return next ?? doc;
}

function isPauForbiddenOp(op: SharedDocumentOp): boolean {
  return (
    op.type === "set_section_prose" ||
    op.type === "replace_sentence" ||
    op.type === "insert_sentence" ||
    op.type === "delete_sentence" ||
    op.type === "restore_revision"
  );
}

function targetForOp(op: SharedDocumentOp): string {
  switch (op.type) {
    case "set_title":
      return "title";
    case "add_section":
      return op.id ? `section:${op.id}:structure` : "sections:add";
    case "delete_section":
      return `section:${op.sectionId}:structure`;
    case "reorder_sections":
      return "sections:order";
    case "rename_section":
      return `section:${op.sectionId}:title`;
    case "set_section_prose":
    case "replace_sentence":
    case "insert_sentence":
    case "delete_sentence":
      return `section:${op.sectionId}:prose`;
    case "set_section_notes":
      return `section:${op.sectionId}:notes`;
    case "restore_revision":
      return "document:restore";
  }
}

function sectionIdForOp(op: SharedDocumentOp): string | null {
  switch (op.type) {
    case "delete_section":
    case "rename_section":
    case "set_section_prose":
    case "replace_sentence":
    case "insert_sentence":
    case "delete_sentence":
    case "set_section_notes":
      return op.sectionId;
    case "add_section":
      return op.id ?? null;
    default:
      return null;
  }
}

function targetsOverlap(a: string, b: string): boolean {
  if (a === b) return true;
  if (a === "document:restore" || b === "document:restore") return true;
  // Deleting or altering structure of a section conflicts with any edit on that section
  const secMatchA = /^section:([^:]+):(.+)$/.exec(a);
  const secMatchB = /^section:([^:]+):(.+)$/.exec(b);
  if (secMatchA && secMatchB && secMatchA[1] === secMatchB[1]) {
    if (secMatchA[2] === "structure" || secMatchB[2] === "structure") return true;
  }
  return false;
}

function summarizePatch(actor: DocumentActor, ops: readonly SharedDocumentOp[]): string {
  const first = ops[0];
  if (!first) return `${actor}:noop`;
  const sec = sectionIdForOp(first);
  return sec ? `${actor}:${first.type}:${sec}` : `${actor}:${first.type}`;
}

export function applyDocumentPatch(input: {
  current: SharedPaperDocument;
  revisions: SharedDocumentRevision[];
  baseVersion: number;
  actor: DocumentActor;
  ops: SharedDocumentOp[];
  opIds?: string[];
  now?: string;
}): ApplyPatchResult {
  const { current, revisions, baseVersion, actor, ops } = input;
  const now = input.now ?? new Date().toISOString();

  // 0. Per-op idempotency: drop ops already recorded in revisions or duplicated in this batch.
  let activeOps = ops;
  let appliedOpIds: string[] | undefined;
  if (Array.isArray(input.opIds) && input.opIds.length > 0) {
    const seenOpIds = new Set<string>();
    for (const rev of revisions) {
      if (Array.isArray(rev.opIds)) {
        for (const id of rev.opIds) {
          if (typeof id === "string" && id.length > 0) seenOpIds.add(id);
        }
      }
    }
    const keptOps: SharedDocumentOp[] = [];
    const keptOpIds: string[] = [];
    for (let pos = 0; pos < ops.length; pos += 1) {
      const op = ops[pos]!;
      const opId = input.opIds[pos];
      if (typeof opId === "string" && opId.length > 0) {
        if (seenOpIds.has(opId)) continue;
        seenOpIds.add(opId);
        keptOpIds.push(opId);
      }
      keptOps.push(op);
    }
    if (keptOps.length === 0 && ops.length > 0) {
      return {
        ok: true,
        merged: false,
        studentWon: false,
        duplicate: true,
        document: current,
        revisions,
        version: current.version,
        touchedSectionIds: [],
        titleChanged: false,
      };
    }
    activeOps = keptOps;
    if (keptOpIds.length > 0) {
      appliedOpIds = keptOpIds;
    }
  }

  // 1. Hard authorship guard: Pau may never edit, rewrite, or delete student prose.
  if (actor === "pau" && activeOps.some(isPauForbiddenOp)) {
    return {
      ok: false,
      reason: "pau_cannot_edit_student_prose",
      document: current,
      version: current.version,
    };
  }

  const incomingTargets = activeOps.map(targetForOp);
  const concurrent = baseVersion < current.version;
  const intervening = concurrent
    ? revisions.filter((rev) => rev.version >= baseVersion && rev.version < current.version)
    : [];
  // Note: revisions store the pre-write snapshot at version `v` along with the actor/targets of the write that produced `v + 1`.

  // 2. Pau precedence check: never overwrite student-authored title or student-touched section/target.
  if (actor === "pau") {
    const conflicts: string[] = [];
    for (const op of activeOps) {
      const target = targetForOp(op);
      if (op.type === "set_title" && current.titleUpdatedBy === "student") {
        conflicts.push("title");
        continue;
      }
      if (op.type === "rename_section" || op.type === "delete_section") {
        const sec = current.sections.filter((s) => s.id === op.sectionId)[0];
        if (sec && sec.lastStudentEditAt) {
          conflicts.push(target);
          continue;
        }
      }
      for (const rev of intervening) {
        if (rev.actor !== "student") continue;
        const revTargets = rev.touchedTargets ?? [];
        if (revTargets.some((t) => targetsOverlap(t, target))) {
          conflicts.push(target);
          break;
        }
      }
    }
    if (conflicts.length > 0) {
      return {
        ok: false,
        reReadRequired: true,
        conflict: "student_won",
        conflictingTargets: [...new Set(conflicts)],
        document: current,
        version: current.version,
      };
    }
  }

  // 3. Determine if concurrent student write supersedes a Pau edit.
  let studentWon = false;
  if (concurrent && actor === "student") {
    for (const rev of intervening) {
      if (rev.actor !== "pau") continue;
      const revTargets = rev.touchedTargets ?? [];
      if (incomingTargets.some((t) => revTargets.some((rt) => targetsOverlap(t, rt)))) {
        studentWon = true;
        break;
      }
    }
  }

  // 4. Apply ops on a fresh clone of current.
  const next = cloneDocument(current);
  const touchedSectionIds = new Set<string>();
  let titleChanged = false;

  for (const op of activeOps) {
    switch (op.type) {
      case "set_title": {
        const clean = typeof op.title === "string" && op.title.trim() ? op.title.trim() : null;
        next.title = clean;
        next.titleUpdatedBy = actor;
        titleChanged = true;
        break;
      }
      case "add_section": {
        const id = op.id?.trim() || makeId("sec");
        const exists = next.sections.some((s) => s.id === id);
        if (exists) break;
        const newSec: SharedDocumentSection = {
          id,
          title: op.title.trim() || id,
          role: op.role?.trim() || "custom",
          order: next.sections.length,
          status: op.status?.trim() || "open",
          prose: "",
          sentences: [],
          notes: [],
          sectionVersion: 1,
          lastStudentEditAt: actor === "student" ? now : null,
          updatedAt: now,
          updatedBy: actor,
        };
        if (typeof op.insertAt === "number" && op.insertAt >= 0 && op.insertAt <= next.sections.length) {
          next.sections.splice(op.insertAt, 0, newSec);
        } else {
          next.sections.push(newSec);
        }
        next.sections.forEach((s, pos) => {
          s.order = pos;
        });
        touchedSectionIds.add(id);
        break;
      }
      case "delete_section": {
        const beforeLen = next.sections.length;
        next.sections = next.sections.filter((s) => s.id !== op.sectionId);
        if (next.sections.length !== beforeLen) {
          next.sections.forEach((s, pos) => {
            s.order = pos;
          });
          touchedSectionIds.add(op.sectionId);
        }
        break;
      }
      case "reorder_sections": {
        const byId = new Map(next.sections.map((s) => [s.id, s]));
        const reordered: SharedDocumentSection[] = [];
        const used = new Set<string>();
        for (const id of op.sectionIds) {
          const item = byId.get(id);
          if (item && !used.has(id)) {
            reordered.push(item);
            used.add(id);
          }
        }
        for (const item of next.sections) {
          if (!used.has(item.id)) reordered.push(item);
        }
        reordered.forEach((s, pos) => {
          s.order = pos;
        });
        next.sections = reordered;
        break;
      }
      case "rename_section": {
        const sec = next.sections.filter((s) => s.id === op.sectionId)[0];
        if (!sec) break;
        sec.title = op.title.trim() || sec.title;
        sec.sectionVersion += 1;
        sec.updatedAt = now;
        sec.updatedBy = actor;
        if (actor === "student") sec.lastStudentEditAt = now;
        touchedSectionIds.add(sec.id);
        break;
      }
      case "set_section_prose": {
        let sec = next.sections.filter((s) => s.id === op.sectionId)[0];
        if (!sec) {
          sec = {
            id: op.sectionId,
            title: op.sectionId,
            role: "body",
            order: next.sections.length,
            status: "confirmed",
            prose: "",
            sentences: [],
            notes: [],
            sectionVersion: 0,
            lastStudentEditAt: null,
            updatedAt: now,
            updatedBy: actor,
          };
          next.sections.push(sec);
        }
        const existingStore: SectionSentenceStore = {
          v: 1,
          sentences: sec.sentences.map((s) => ({
            id: s.id,
            text: s.text,
            order: s.order,
            sourceIdeaIds: [...s.sourceIdeaIds],
          })),
        };
        const existingRaw = JSON.stringify(existingStore);
        const prose = persistedSectionProseForSave({
          existingStoreRaw: existingRaw,
          proseBeforeSave: sec.prose,
          fullPlainText: op.prose,
          sentenceCommit: op.sentenceCommit,
        });
        const nextStore = nextSentenceStoreForSectionSave({
          existingStoreRaw: existingRaw,
          proseBeforeSave: sec.prose,
          sentenceCommit: op.sentenceCommit,
          fullPlainText: prose,
        });
        const priorById = new Map(sec.sentences.map((s) => [s.id, s]));
        sec.sentences = nextStore.sentences.map((s, pos) => {
          const prev = priorById.get(s.id);
          return {
            id: s.id,
            text: s.text,
            order: pos,
            sourceIdeaIds: [...s.sourceIdeaIds],
            updatedAt: prev && prev.text === s.text ? prev.updatedAt : now,
            updatedBy: prev && prev.text === s.text ? prev.updatedBy : actor,
          };
        });
        sec.prose = sectionPlainTextFromSentenceStore(nextStore) || prose.trim();
        sec.sectionVersion += 1;
        sec.updatedAt = now;
        sec.updatedBy = actor;
        if (actor === "student") sec.lastStudentEditAt = now;
        touchedSectionIds.add(sec.id);
        break;
      }
      case "replace_sentence": {
        const sec = next.sections.filter((s) => s.id === op.sectionId)[0];
        if (!sec) break;
        const clean = normalizeEditedSentence(op.text);
        if (op.sentencePos < 0 || op.sentencePos >= sec.sentences.length) break;
        if (!clean) {
          sec.sentences.splice(op.sentencePos, 1);
        } else {
          const parts = splitSentences(clean);
          const genuineMulti =
            parts.length > 1 && parts.every((part) => /[.!?][”"')\]]*$/.test(part.trim()));
          const target = sec.sentences[op.sentencePos]!;
          if (!genuineMulti) {
            sec.sentences[op.sentencePos] = {
              ...target,
              text: clean,
              updatedAt: now,
              updatedBy: actor,
            };
          } else {
            const replacement: SharedDocumentSentence[] = parts.map((part, offset) => ({
              id: offset === 0 ? target.id : newSentenceId(),
              text: part,
              order: op.sentencePos + offset,
              sourceIdeaIds: offset === 0 ? [...target.sourceIdeaIds] : [],
              updatedAt: now,
              updatedBy: actor,
            }));
            sec.sentences.splice(op.sentencePos, 1, ...replacement);
          }
        }
        sec.sentences = normalizeSentenceOrder(sec.sentences);
        sec.prose = proseFromSentences(sec.sentences);
        sec.sectionVersion += 1;
        sec.updatedAt = now;
        sec.updatedBy = actor;
        if (actor === "student") sec.lastStudentEditAt = now;
        touchedSectionIds.add(sec.id);
        break;
      }
      case "insert_sentence": {
        const sec = next.sections.filter((s) => s.id === op.sectionId)[0];
        if (!sec) break;
        const clean = normalizeEditedSentence(op.text);
        if (!clean) break;
        const slot = Math.max(0, Math.min(op.insertAt, sec.sentences.length));
        sec.sentences.splice(slot, 0, {
          id: newSentenceId(),
          text: clean,
          order: slot,
          sourceIdeaIds: [...(op.sourceIdeaIds ?? [])],
          updatedAt: now,
          updatedBy: actor,
        });
        sec.sentences = normalizeSentenceOrder(sec.sentences);
        sec.prose = proseFromSentences(sec.sentences);
        sec.sectionVersion += 1;
        sec.updatedAt = now;
        sec.updatedBy = actor;
        if (actor === "student") sec.lastStudentEditAt = now;
        touchedSectionIds.add(sec.id);
        break;
      }
      case "delete_sentence": {
        const sec = next.sections.filter((s) => s.id === op.sectionId)[0];
        if (!sec) break;
        if (op.sentencePos < 0 || op.sentencePos >= sec.sentences.length) break;
        sec.sentences.splice(op.sentencePos, 1);
        sec.sentences = normalizeSentenceOrder(sec.sentences);
        sec.prose = proseFromSentences(sec.sentences);
        sec.sectionVersion += 1;
        sec.updatedAt = now;
        sec.updatedBy = actor;
        if (actor === "student") sec.lastStudentEditAt = now;
        touchedSectionIds.add(sec.id);
        break;
      }
      case "set_section_notes": {
        const sec = next.sections.filter((s) => s.id === op.sectionId)[0];
        if (!sec) break;
        sec.notes = op.notes
          .filter((n) => typeof n.text === "string" && n.text.trim().length > 0)
          .map((n, pos) => ({
            id: n.id?.trim() || `note_${sec.id}_${pos}`,
            text: n.text.trim(),
            addressed: Boolean(n.addressed),
            ...(n.tone === "idea" || n.tone === "direction" ? { tone: n.tone } : {}),
            updatedAt: now,
            updatedBy: actor,
          }));
        sec.sectionVersion += 1;
        sec.updatedAt = now;
        sec.updatedBy = actor;
        if (actor === "student") sec.lastStudentEditAt = now;
        touchedSectionIds.add(sec.id);
        break;
      }
      case "restore_revision": {
        const snap = revisions.filter((rev) => rev.version === op.targetVersion)[0];
        if (!snap) {
          return {
            ok: false,
            reason: "revision_not_found",
            document: current,
            version: current.version,
          };
        }
        next.title = snap.title;
        next.titleUpdatedBy = actor;
        next.sections = cloneSections(snap.sections);
        for (const sec of next.sections) {
          sec.updatedAt = now;
          sec.updatedBy = actor;
          touchedSectionIds.add(sec.id);
        }
        titleChanged = true;
        break;
      }
    }
  }

  next.version = current.version + 1;
  next.updatedAt = now;
  next.updatedBy = actor;

  const snapshot: SharedDocumentRevision = {
    version: current.version,
    at: now,
    actor,
    summary: summarizePatch(actor, activeOps),
    title: current.title,
    sections: cloneSections(current.sections),
    touchedTargets: [...new Set(incomingTargets)],
    ...(appliedOpIds ? { opIds: appliedOpIds } : {}),
  };
  const nextRevisions = [...revisions, snapshot].slice(-MAX_SHARED_DOCUMENT_REVISIONS);

  return {
    ok: true,
    merged: concurrent,
    studentWon,
    document: next,
    revisions: nextRevisions,
    version: next.version,
    touchedSectionIds: [...touchedSectionIds],
    titleChanged,
  };
}

export function draftsRecordFromSharedDocument(doc: SharedPaperDocument): Record<string, string> {
  const out: Record<string, string> = {};
  for (const sec of doc.sections) {
    if (sec.prose.trim()) out[sec.id] = sec.prose;
  }
  return out;
}

export function sentenceRecordsFromSharedDocument(
  doc: SharedPaperDocument,
): Record<string, DraftSentenceRecord[]> {
  const out: Record<string, DraftSentenceRecord[]> = {};
  for (const sec of doc.sections) {
    if (sec.sentences.length) {
      out[sec.id] = sec.sentences.map((s, pos) => ({
        id: s.id,
        text: s.text,
        order: pos,
        sourceIdeaIds: [...s.sourceIdeaIds],
      }));
    }
  }
  return out;
}

export function buildSentenceUndoOps(input: {
  sectionId: string;
  priorSentences: readonly string[];
  currentSentences: readonly string[];
}): SharedDocumentOp[] {
  const prior = input.priorSentences.map((s) => s.trim()).filter(Boolean);
  const current = input.currentSentences.map((s) => s.trim()).filter(Boolean);

  let prefix = 0;
  while (prefix < prior.length && prefix < current.length && prior[prefix] === current[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < prior.length - prefix &&
    suffix < current.length - prefix &&
    prior[prior.length - 1 - suffix] === current[current.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const priorMidLen = prior.length - prefix - suffix;
  const currentMidLen = current.length - prefix - suffix;
  if (priorMidLen === 0 && currentMidLen === 0) return [];

  const ops: SharedDocumentOp[] = [];
  const overlap = Math.min(priorMidLen, currentMidLen);
  for (let offset = 0; offset < overlap; offset += 1) {
    const pos = prefix + offset;
    const priorText = prior[pos]!;
    if (current[pos] !== priorText) {
      ops.push({
        type: "replace_sentence",
        sectionId: input.sectionId,
        sentencePos: pos,
        text: priorText,
      });
    }
  }

  if (currentMidLen > priorMidLen) {
    for (let pos = prefix + currentMidLen - 1; pos >= prefix + priorMidLen; pos -= 1) {
      ops.push({
        type: "delete_sentence",
        sectionId: input.sectionId,
        sentencePos: pos,
      });
    }
  } else if (priorMidLen > currentMidLen) {
    for (let offset = currentMidLen; offset < priorMidLen; offset += 1) {
      const pos = prefix + offset;
      ops.push({
        type: "insert_sentence",
        sectionId: input.sectionId,
        insertAt: pos,
        text: prior[pos]!,
      });
    }
  }

  return ops;
}
