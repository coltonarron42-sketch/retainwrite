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

export type AssignmentDraft = {
  /** The text in the box (their words or a pasted assignment). */
  text: string;
  /** Names of files attached but not sent yet. The files themselves are only stored on Send. */
  files: string[];
};

const MAX_TEXT = 49_000;
const MAX_FILES = 12;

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

/** Files attached before the refresh can't come back on their own (the browser drops them). */
export function reattachNote(files: string[], hasText = false): string | null {
  const names = files.filter(Boolean);
  if (!names.length) return null;
  const list =
    names.length === 1
      ? names[0]
      : names.length === 2
        ? `${names[0]} and ${names[1]}`
        : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
  return `Before the page reloaded you'd attached ${list}. Tap + to add ${names.length === 1 ? "it" : "them"} again${hasText ? "; your text is still here" : ""}.`;
}
