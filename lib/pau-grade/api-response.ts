import { clientSafePauGradeSnapshot } from "@/lib/pau-grade/section-texts";
import { pauGradeIsOutOfDate } from "@/lib/pau-grade/stale-grade";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

export type PauGradeApiPayload = {
  ok: true;
  snapshot: PauGradeSnapshot;
  historyCount: number;
  outOfDate: boolean;
};

export function buildPauGradeApiPayload(input: {
  snapshot: PauGradeSnapshot;
  historyCount: number;
  currentHashes: Record<string, string>;
}): PauGradeApiPayload {
  const snapshot = clientSafePauGradeSnapshot(input.snapshot);
  return {
    ok: true,
    snapshot,
    historyCount: input.historyCount,
    outOfDate: pauGradeIsOutOfDate(snapshot, input.currentHashes),
  };
}