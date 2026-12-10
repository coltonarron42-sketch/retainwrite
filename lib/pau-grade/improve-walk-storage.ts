import { readScoped, writeScoped } from "@/lib/local/user-scope";

export type PauGradeImproveWalkPhase = "idle" | "walking" | "complete_prompt";

export type PauGradeImproveWalkProgress = {
  v: 1;
  snapshotAt: number;
  stopIndex: number;
  phase: PauGradeImproveWalkPhase;
};

function storageKey(paperId: string) {
  return `pau-grade-improve:${paperId}`;
}

export function readImproveWalkProgress(paperId: string): PauGradeImproveWalkProgress | null {
  try {
    const raw = readScoped(storageKey(paperId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PauGradeImproveWalkProgress;
    if (parsed?.v !== 1 || typeof parsed.snapshotAt !== "number") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeImproveWalkProgress(paperId: string, progress: PauGradeImproveWalkProgress | null) {
  try {
    if (!progress) writeScoped(storageKey(paperId), "");
    else writeScoped(storageKey(paperId), JSON.stringify(progress));
  } catch {
    /* private mode */
  }
}

export function progressMatchesSnapshot(
  progress: PauGradeImproveWalkProgress | null,
  snapshotAt: number,
): boolean {
  return Boolean(progress && progress.snapshotAt === snapshotAt && progress.phase !== "idle");
}