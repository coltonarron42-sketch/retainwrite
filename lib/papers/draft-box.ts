export type SavedDraftRow = {
  field_key?: string | null;
  fieldKey?: string | null;
  draft_text?: string | null;
  text?: string | null;
};

/** In-progress text for one section. Committed sentences use the key without this suffix. */
export function draftWipKey(sectionKey: string): string {
  return `draft:${sectionKey}:wip`;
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
    if (key.endsWith(":wip")) {
      const sectionKey = key.slice("draft:".length, -":wip".length);
      if (sectionKey) wip[sectionKey] = text;
      continue;
    }
    const sectionKey = key.slice("draft:".length);
    if (sectionKey && text.trim()) committed[sectionKey] = text;
  }
  return { committed, wip };
}

/** Saved typed text wins. The Your notes prefill is used only when that section has no saved box. */
export function draftBoxText(notesPrefill: string, saved?: string | null): string {
  if (typeof saved === "string") return saved;
  return notesPrefill;
}

/** Reload path: read the same draft:section:wip row the box writes, then prefill only if it is absent. */
export function reloadDraftBox(input: {
  sectionKey: string;
  notesPrefill: string;
  rows: SavedDraftRow[];
}): string {
  const { wip } = sectionDraftsFromSaves(input.rows);
  const saved = Object.prototype.hasOwnProperty.call(wip, input.sectionKey) ? wip[input.sectionKey] : undefined;
  return draftBoxText(input.notesPrefill, saved);
}
