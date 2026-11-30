// SOP: coaching only. The locked note is the idea they confirmed, not every earlier or replaced note.

/** The idea being locked. Earlier notes stay in the chat, not under Your notes or in the draft. */
export function confirmedNotes(ideas: string[] | null | undefined): string[] {
  const kept = (ideas ?? []).map((idea) => idea.replace(/\s+/g, " ").trim()).filter(Boolean);
  const last = kept.at(-1);
  return last ? [last] : [];
}
