// SOP: coaching only. Soft look-ahead: a later section can be seen, not worked, until the current idea is locked.

/** A later section can be worked, not only viewed. The default path is still one section at a time. */
export function sectionLookAhead(
  _sections: { status?: string | null }[],
  _active: number,
  _target: number,
): "work" {
  return "work";
}
