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

function stage2LeavingKey(paperId: string): string {
  return `rw:stage2-leaving:${paperId}`;
}

/** Set once the start has committed to opening Stage 2. Cleared only on a failed start, or when Stage 2 mounts. */
export function markStage2Leaving(paperId: string): void {
  if (!paperId) return;
  markPendingStage2(paperId);
  try {
    sessionStorage.setItem(stage2LeavingKey(paperId), "1");
  } catch {
    /* private mode or prerender */
  }
}

export function isStage2Leaving(paperId: string): boolean {
  if (!paperId) return false;
  try {
    return sessionStorage.getItem(stage2LeavingKey(paperId)) === "1";
  } catch {
    return false;
  }
}

/** Starting… stays up for the whole wait, including after a remount (QA #109). */
export function beginCoachingBusy(paperId: string, confirming: boolean): boolean {
  return confirming || isPendingStage2(paperId) || isStage2Leaving(paperId);
}

export function clearPendingStage2(paperId: string): void {
  if (!paperId) return;
  releaseStage2Start(paperId);
  try {
    sessionStorage.removeItem(pendingStage2Key(paperId));
    sessionStorage.removeItem(stage2LeavingKey(paperId));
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

/** In-memory lock so a second tap (or a remount mid-flight) does not POST confirm twice. */
const stage2Starts = new Map<string, Promise<boolean>>();

export function inFlightStage2Start(paperId: string): boolean {
  return Boolean(paperId) && stage2Starts.has(paperId);
}

/** Join an in-flight start, or record this one. Returns false if a start is already running. */
export function claimStage2Start(paperId: string, work?: Promise<boolean>): boolean {
  if (!paperId || stage2Starts.has(paperId)) return false;
  stage2Starts.set(paperId, work ?? Promise.resolve(true));
  return true;
}

export function shareStage2Start(paperId: string, start: () => Promise<boolean>): Promise<boolean> {
  if (!paperId) return Promise.resolve(false);
  const existing = stage2Starts.get(paperId);
  if (existing) return existing;
  const work = start().catch((err) => {
    releaseStage2Start(paperId);
    throw err;
  });
  stage2Starts.set(paperId, work);
  return work;
}

export function releaseStage2Start(paperId: string): void {
  if (!paperId) return;
  stage2Starts.delete(paperId);
}

/**
 * Remount while pending: keep Starting… and resume completeStage1 only for
 * THIS paper, with a confirmed assignment. Empty untitled papers must not
 * resume (QA #111).
 */
export function shouldResumePendingStage2(input: {
  paperId: string;
  pending: boolean;
  paper: { title?: string | null } | null | undefined;
  requirements: unknown | null | undefined;
  confirmReady: boolean;
  resumePending?: boolean;
}): boolean {
  if (!input.paperId || !input.pending) return false;
  if (input.resumePending || !input.confirmReady) return false;
  if (!input.paper || !input.requirements) return false;
  return true;
}

/** Second Begin coaching tap while Starting… is a no-op (QA #109). */
export function claimBeginCoaching(lock: { current: boolean }): boolean {
  if (lock.current) return false;
  lock.current = true;
  return true;
}

export function releaseBeginCoaching(lock: { current: boolean }): void {
  lock.current = false;
}
