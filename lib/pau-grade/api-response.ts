import { deliverableMatchesSnapshot, type PauGradeDeliverableRecord } from "@/lib/pau-grade/deliverable-types";
import { clientSafePauGradeSnapshot } from "@/lib/pau-grade/section-texts";
import { pauGradeIsOutOfDate } from "@/lib/pau-grade/stale-grade";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

export type PauGradeDeliverableView = {
  status: "pending" | "ready" | "failed";
  ink: "red" | "blue" | null;
  error?: string | null;
};

export type PauGradeApiPayload = {
  ok: true;
  snapshot: PauGradeSnapshot;
  historyCount: number;
  outOfDate: boolean;
  deliverable?: PauGradeDeliverableView;
};

export function pauGradeDeliverableView(
  deliverable: PauGradeDeliverableRecord | null | undefined,
  snapshotAt: number,
): PauGradeDeliverableView | undefined {
  if (!deliverable || deliverable.snapshotAt !== snapshotAt) return undefined;
  if (deliverable.status === "pending") {
    return { status: "pending", ink: deliverable.ink, error: null };
  }
  if (deliverable.status === "failed") {
    return { status: "failed", ink: deliverable.ink, error: deliverable.error ?? null };
  }
  if (deliverableMatchesSnapshot(deliverable, snapshotAt)) {
    return { status: "ready", ink: deliverable.ink, error: null };
  }
  return { status: "pending", ink: deliverable.ink, error: null };
}

export function buildPauGradeApiPayload(input: {
  snapshot: PauGradeSnapshot;
  historyCount: number;
  currentHashes: Record<string, string>;
  deliverable?: PauGradeDeliverableRecord | null;
}): PauGradeApiPayload {
  const snapshot = clientSafePauGradeSnapshot(input.snapshot);
  const view = pauGradeDeliverableView(input.deliverable ?? null, snapshot.at);
  return {
    ok: true,
    snapshot,
    historyCount: input.historyCount,
    outOfDate: pauGradeIsOutOfDate(snapshot, input.currentHashes),
    deliverable: view,
  };
}