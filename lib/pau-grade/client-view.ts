import { clientSafePauGradeSnapshot } from "@/lib/pau-grade/section-texts";
import type { PauGradeHistory, PauGradeSnapshot } from "@/lib/pau-grade/types";

export type ClientPauGradeView = {
  ok: true;
  snapshot: PauGradeSnapshot;
  historyCount: number;
};

export function latestSnapshot(history: PauGradeHistory | null): PauGradeSnapshot | null {
  if (!history?.snapshots?.length) return null;
  return history.snapshots[history.snapshots.length - 1] ?? null;
}

export function clientPauGradeView(history: PauGradeHistory): ClientPauGradeView | { ok: false } {
  const snapshot = latestSnapshot(history);
  if (!snapshot) return { ok: false };
  return {
    ok: true,
    snapshot: clientSafePauGradeSnapshot(snapshot),
    historyCount: history.snapshots.length,
  };
}

/** Strip server-only fields before JSON responses (parity with flow checks). */
export function clientSafePauGradePayload<T extends Record<string, unknown>>(payload: T): Record<string, unknown> {
  const { ghostStructure: _g, ghostDraft: _d, rawModel: _m, ...safe } = payload as T & {
    ghostStructure?: unknown;
    ghostDraft?: unknown;
    rawModel?: unknown;
  };
  if (safe.snapshot && typeof safe.snapshot === "object") {
    safe.snapshot = clientSafePauGradeSnapshot(safe.snapshot as PauGradeSnapshot);
  }
  return safe;
}