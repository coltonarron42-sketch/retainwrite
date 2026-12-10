// SOP: coaching only, never generate submission text

import type { PauGradeInkTone } from "@/lib/pau-grade/hand-graded-ink";

export const PAU_GRADE_DELIVERABLE_KEY = "server:pau_grade_deliverable";

/** Bump when hand-graded PDF/Word output changes so stored files re-render. */
export const HAND_GRADED_RENDER_VERSION = 2;

export type PauGradeDeliverableStatus = "pending" | "ready" | "failed";

export type PauGradeDeliverableRecord = {
  v: 1;
  /** Links this file to PauGradeSnapshot.at from history. */
  snapshotAt: number;
  /** Must match HAND_GRADED_RENDER_VERSION for a cached export to be used. */
  renderVersion?: number;
  ink: PauGradeInkTone;
  status: PauGradeDeliverableStatus;
  generatedAt: number;
  error?: string;
  pdfBase64?: string;
  docxBase64?: string;
};

export function parsePauGradeDeliverable(raw: string | null | undefined): PauGradeDeliverableRecord | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as PauGradeDeliverableRecord;
    if (parsed?.v !== 1 || typeof parsed.snapshotAt !== "number") return null;
    if (parsed.ink !== "red" && parsed.ink !== "blue") return null;
    if (parsed.status !== "ready" && parsed.status !== "failed" && parsed.status !== "pending") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function deliverableMatchesSnapshot(
  record: PauGradeDeliverableRecord | null,
  snapshotAt: number | null | undefined,
): boolean {
  if (!record || snapshotAt == null) return false;
  return (
    record.snapshotAt === snapshotAt &&
    record.status === "ready" &&
    Boolean(record.pdfBase64) &&
    record.renderVersion === HAND_GRADED_RENDER_VERSION
  );
}