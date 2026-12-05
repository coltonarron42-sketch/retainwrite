/**
 * Stage 2 resume. A locked section has no choices, so a return that lands on
 * one opens the first section that still needs attention.
 */

export function isOpenSection(section: { status: string } | undefined): boolean {
  return Boolean(section && section.status !== "confirmed" && section.status !== "skipped");
}

/** The next unfinished section after `index`, then any unfinished one before it. */
export function nextOpenSection(sections: { status: string }[], index: number): number {
  for (let i = Math.max(0, index + 1); i < sections.length; i += 1) {
    if (isOpenSection(sections[i])) return i;
  }
  const end = Math.min(Math.max(index, 0), sections.length);
  for (let i = 0; i < end; i += 1) {
    if (isOpenSection(sections[i])) return i;
  }
  return -1;
}

/**
 * Keep an in-progress section. If the restored index is locked (or missing)
 * and later work remains, open that work instead.
 */
export function resumeCoachingIndex(
  sections: { status: string; recap?: "ask" | "deeper" | "done" | null }[],
  index: number,
): number {
  const here = sections[index];
  if (here && (here.recap === "ask" || here.recap === "deeper")) return index;
  if (isOpenSection(here)) return index;
  const next = nextOpenSection(sections, index);
  if (next >= 0) return next;
  return index >= 0 ? index : 0;
}
