import type { PauGradeHistory } from "@/lib/pau-grade/types";

export function parsePauGradeHistory(raw: string | null | undefined): PauGradeHistory {
  const empty: PauGradeHistory = { v: 1, snapshots: [] };
  if (!raw?.trim()) return empty;
  try {
    const parsed = JSON.parse(raw) as PauGradeHistory;
    if (parsed?.v !== 1 || !Array.isArray(parsed.snapshots)) return empty;
    return parsed;
  } catch {
    return empty;
  }
}