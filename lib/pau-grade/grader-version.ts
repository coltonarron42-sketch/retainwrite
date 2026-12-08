// SOP: coaching only, never generate submission text

/** Bump when section notes, examples, or reasoning logic changes (stale snapshots fully re-grade). */
export const PAU_GRADER_VERSION = 2;

export function snapshotNeedsFullRegrade(graderVersion: number | undefined | null): boolean {
  return (graderVersion ?? 0) < PAU_GRADER_VERSION;
}