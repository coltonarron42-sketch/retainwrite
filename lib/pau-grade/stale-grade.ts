import { changedSectionKeys } from "@/lib/papers/section-text-hash";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

export function pauGradeIsOutOfDate(
  snapshot: PauGradeSnapshot | null | undefined,
  currentHashes: Record<string, string>,
): boolean {
  if (!snapshot?.sectionHashes) return false;
  return changedSectionKeys(snapshot.sectionHashes, currentHashes).length > 0;
}