export type SavedDraftRow = {
  field_key?: string | null;
  fieldKey?: string | null;
  draft_text?: string | null;
  text?: string | null;
};

/** The section's paper text. Skeleton, edit box, and export all read this key. */
export function sectionContentKey(sectionKey: string): string {
  return `draft:${sectionKey}`;
}

/** Older in-progress rows. Read only so a saved edit is not stranded off the paper. */
export function draftWipKey(sectionKey: string): string {
  return `draft:${sectionKey}:wip`;
}

/** Ordered sentence records with source-idea links (PC-46). Not used for section prose display. */
export function isSectionDraftAuxKey(key: string): boolean {
  return key.endsWith(":wip") || key.endsWith(":sentences");
}

/**
 * Split autosave rows into committed sentences and the open box.
 * A missing wip key means the box was never saved. An empty wip string means the student cleared it.
 */
export function sectionDraftsFromSaves(rows: SavedDraftRow[]): {
  committed: Record<string, string>;
  wip: Record<string, string>;
} {
  const committed: Record<string, string> = {};
  const wip: Record<string, string> = {};
  for (const row of rows) {
    const key = String(row.field_key ?? row.fieldKey ?? "");
    const text = String(row.draft_text ?? row.text ?? "");
    if (!key.startsWith("draft:")) continue;
    if (isSectionDraftAuxKey(key)) {
      if (key.endsWith(":wip")) {
        const sectionKey = key.slice("draft:".length, -":wip".length);
        if (sectionKey) wip[sectionKey] = text;
      }
      continue;
    }
    const sectionKey = key.slice("draft:".length);
    if (sectionKey) committed[sectionKey] = text;
  }
  return { committed, wip };
}

/**
 * One map of section text. A content row wins, including a cleared box.
 * A leftover wip row is used only when that section has no content row yet.
 */
export function paperDraftsFromRows(rows: SavedDraftRow[]): Record<string, string> {
  const { committed, wip } = sectionDraftsFromSaves(rows);
  const drafts = { ...committed };
  for (const [key, text] of Object.entries(wip)) {
    if (!Object.prototype.hasOwnProperty.call(drafts, key)) drafts[key] = text;
  }
  return drafts;
}

/** Saved typed text wins. The Your notes prefill is used only when that section has no saved box. */
export function draftBoxText(notesPrefill: string, saved?: string | null): string {
  if (typeof saved === "string") return saved;
  return notesPrefill;
}

/** Reload path: the content row the box writes. Notes only when that section was never saved. */
export function reloadDraftBox(input: {
  sectionKey: string;
  notesPrefill: string;
  rows: SavedDraftRow[];
}): string {
  const drafts = paperDraftsFromRows(input.rows);
  const saved = Object.prototype.hasOwnProperty.call(drafts, input.sectionKey) ? drafts[input.sectionKey] : undefined;
  return draftBoxText(input.notesPrefill, saved);
}
