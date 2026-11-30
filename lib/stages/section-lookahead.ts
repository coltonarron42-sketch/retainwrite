// SOP: coaching only. Soft look-ahead: a later section can be seen, not worked, until the current idea is locked.

/** Working ahead is allowed. The default path is still one section at a time; this never blocks a later section. */
export function sectionLookAhead(
  _sections: { status?: string | null }[],
  _active: number,
  _target: number,
): "work" {
  return "work";
}
