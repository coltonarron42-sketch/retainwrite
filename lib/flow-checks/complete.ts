// SOP: coaching only, never generate submission text

import type { FlowChecksProgress } from "@/lib/flow-checks/types";

/**
 * Flow checks proofing pass is done — student reached formatting (finalPassDone)
 * or already finished the formatting step.
 */
export function flowChecksComplete(progress: FlowChecksProgress | null | undefined): boolean {
  return Boolean(progress?.finalPassDone);
}

/** App may recommend or surface Pau's Grade only after flow checks complete. */
export function shouldRecommendPauGrade(progress: FlowChecksProgress | null | undefined): boolean {
  return flowChecksComplete(progress);
}

/** My Papers may show "View grade" when a snapshot exists regardless of flow position. */
export function mayShowExistingPauGradeLink(hasSavedGrade: boolean): boolean {
  return hasSavedGrade;
}