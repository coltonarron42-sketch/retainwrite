/**
 * t265u (Nov 28, 2026): Stage 1 autosave for the assignment box itself. What the student typed or
 * pasted about the assignment, and the names of the files they attached, survive a refresh before
 * they press Send. Saved in paper_autosaves under its own key (no schema change); the device copy
 * (lib/papers/local-draft.ts) shows it at once and the newer of the two wins.
 *
 * The key must NOT start with "stage1:": the brief route treats any "stage1:%" row as "already
 * answered Stage 1 questions" and would put a fresh paper on the old Stage 1 plan.
 * // SOP: coaching only, never generate submission text
 */
import { newerDraftText, type LocalDraft } from "@/lib/papers/local-draft";

export const ASSIGNMENT_DRAFT_FIELD = "intake:assignment_draft";
export const STAGED_FILES_FIELD = "intake:staged_files";

export type StagedFileSnapshot = {
  id: string;
  persistedFileId?: string;
  filename: string;
  mime: string;
  byteSize: number;
  extractedText: string;
  method: string;
  fileType?: string;
};

export type AssignmentDraft = {
  /** The text in the box (their words or a pasted assignment). */
  text: string;
  /** Names of files attached but not sent yet. The files themselves are only stored on Send. */
  files: string[];
};

const MAX_TEXT = 49_000;
const MAX_FILES = 12;
const MAX_SNAPSHOT_TEXT = 40_000;

export function emptyAssignmentDraft(d: AssignmentDraft | null | undefined): boolean {
  return !d || (!d.text.trim() && d.files.length === 0);
}

export function serializeAssignmentDraft(d: AssignmentDraft): string {
  if (emptyAssignmentDraft(d)) return "";
  return JSON.stringify({
    text: d.text.slice(0, MAX_TEXT),
    files: d.files.map((f) => String(f).slice(0, 200)).filter(Boolean).slice(0, MAX_FILES),
  });
}

/** A saved draft, or null. Older plain-text values are read as text only. */
export function parseAssignmentDraft(raw: string | null | undefined): AssignmentDraft | null {
  const s = String(raw ?? "");
  if (!s.trim()) return null;
  try {
    const o = JSON.parse(s) as Partial<AssignmentDraft>;
    if (o && typeof o === "object") {
      const d: AssignmentDraft = {
        text: typeof o.text === "string" ? o.text : "",
        files: Array.isArray(o.files) ? o.files.filter((f): f is string => typeof f === "string" && Boolean(f.trim())) : [],
      };
      return emptyAssignmentDraft(d) ? null : d;
    }
  } catch {
    /* plain text */
  }
  return { text: s, files: [] };
}

/** The newer of the device copy and the server copy, parsed. */
export function restoreAssignmentDraft(
  local: LocalDraft | null,
  server: { text: string; updatedAt?: string | null } | null,
): AssignmentDraft | null {
  return parseAssignmentDraft(newerDraftText(local, server));
}

/** Serialize ready staged files as bounded text snapshots for reload persistence. */
export function serializeStagedFiles(files: StagedFileSnapshot[]): string {
  const valid = files
    .filter((f) => f && typeof f.id === "string" && f.id.trim() && typeof f.filename === "string" && f.filename.trim())
    .slice(0, MAX_FILES);
  if (!valid.length) return "";
  const perFileBudget = Math.min(
    MAX_SNAPSHOT_TEXT,
    Math.max(2_000, Math.floor(MAX_TEXT / valid.length) - 400),
  );
  const compact = valid.map((f) => ({
    id: f.id.slice(0, 80),
    ...(f.persistedFileId ? { persistedFileId: f.persistedFileId.slice(0, 80) } : {}),
    filename: f.filename.slice(0, 200),
    mime: (f.mime || "application/octet-stream").slice(0, 120),
    byteSize: Number.isFinite(f.byteSize) && f.byteSize >= 0 ? Math.floor(f.byteSize) : 0,
    extractedText: String(f.extractedText ?? "").slice(0, perFileBudget),
    method: (f.method || "manual").slice(0, 60),
    ...(f.fileType ? { fileType: f.fileType.slice(0, 32) } : {}),
  }));
  return JSON.stringify(compact);
}

/** Parse serialized staged-file snapshots. */
export function parseStagedFiles(raw: string | null | undefined): StagedFileSnapshot[] {
  const s = String(raw ?? "").trim();
  if (!s) return [];
  try {
    const parsed = JSON.parse(s) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: StagedFileSnapshot[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const row = item as Partial<StagedFileSnapshot>;
      if (typeof row.id !== "string" || !row.id.trim()) continue;
      if (typeof row.filename !== "string" || !row.filename.trim()) continue;
      out.push({
        id: row.id.trim(),
        ...(typeof row.persistedFileId === "string" && row.persistedFileId.trim()
          ? { persistedFileId: row.persistedFileId.trim() }
          : {}),
        filename: row.filename.trim(),
        mime: typeof row.mime === "string" && row.mime.trim() ? row.mime.trim() : "application/octet-stream",
        byteSize: typeof row.byteSize === "number" && Number.isFinite(row.byteSize) ? row.byteSize : 0,
        extractedText: typeof row.extractedText === "string" ? row.extractedText : "",
        method: typeof row.method === "string" && row.method.trim() ? row.method.trim() : "manual",
        ...(typeof row.fileType === "string" && row.fileType.trim() ? { fileType: row.fileType.trim() } : {}),
      });
      if (out.length >= MAX_FILES) break;
    }
    return out;
  } catch {
    return [];
  }
}

/** The newer of the local staged-file snapshot and server snapshot, parsed. */
export function restoreStagedFiles(
  local: LocalDraft | null,
  server: { text: string; updatedAt?: string | null } | null,
): StagedFileSnapshot[] {
  return parseStagedFiles(newerDraftText(local, server));
}
