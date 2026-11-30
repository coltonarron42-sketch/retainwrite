// The loop_session row is the session JSON only. An utterance must not share that row.

export type AutosaveDraftRow = {
  fieldKey: string;
  draftText: string;
  submitted: boolean;
};

function sessionJson(value: unknown): string | null {
  if (value === undefined) return null;
  return JSON.stringify(value);
}

function looksLikeSessionJson(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return false;
  try {
    const value = JSON.parse(trimmed) as unknown;
    return Boolean(value && typeof value === "object");
  } catch {
    return false;
  }
}

/**
 * Rows to upsert for one autosave. loop_session is written once, as JSON.
 * A stance or outline field keeps the utterance on its own row.
 */
export function autosaveDraftRows(input: {
  fieldKey: string;
  text: string;
  submitted?: boolean;
  session?: unknown;
}): AutosaveDraftRow[] {
  const json = sessionJson(input.session) ?? (input.fieldKey === "loop_session" && looksLikeSessionJson(input.text) ? input.text : null);
  if (input.fieldKey === "loop_session") {
    return json ? [{ fieldKey: "loop_session", draftText: json, submitted: true }] : [];
  }
  const rows: AutosaveDraftRow[] = [
    { fieldKey: input.fieldKey, draftText: input.text, submitted: Boolean(input.submitted) },
  ];
  if (json) rows.push({ fieldKey: "loop_session", draftText: json, submitted: true });
  return rows;
}
