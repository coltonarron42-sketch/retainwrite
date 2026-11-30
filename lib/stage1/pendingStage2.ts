// SOP: coaching only, never generate submission text.

/** Survives an intake remount so Begin coaching stays on Starting… until Stage 2 opens (QA #109). */

export function pendingStage2Key(paperId: string): string {
  return `rw:pending-stage2:${paperId}`;
}

export function markPendingStage2(paperId: string): void {
  if (!paperId) return;
  try {
    sessionStorage.setItem(pendingStage2Key(paperId), "1");
  } catch {
    /* private mode or prerender */
  }
}

export function clearPendingStage2(paperId: string): void {
  if (!paperId) return;
  try {
    sessionStorage.removeItem(pendingStage2Key(paperId));
  } catch {
    /* ignore */
  }
}

export function isPendingStage2(paperId: string): boolean {
  if (!paperId) return false;
  try {
    return sessionStorage.getItem(pendingStage2Key(paperId)) === "1";
  } catch {
    return false;
  }
}
