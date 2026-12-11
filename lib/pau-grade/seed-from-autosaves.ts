import { buildPauGradeApiPayload } from "@/lib/pau-grade/api-response";
import { clientPauGradeView } from "@/lib/pau-grade/client-view";
import { pauGradeContextFromAutosaves } from "@/lib/pau-grade/grade-paper-context";
import { parsePauGradeHistory } from "@/lib/pau-grade/history";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { PAU_GRADE_HISTORY_KEY } from "@/lib/pau-grade/types";

export type PauGradeSeed = {
  snapshot: PauGradeSnapshot;
  outOfDate: boolean;
};

type AutosaveRow = { field_key?: string | null; draft_text?: string | null };

/** Match GET /pau-grade payload from autosave rows (server-rendered draft pages). */
export function pauGradeSeedFromAutosaves(rows: AutosaveRow[]): PauGradeSeed | null {
  const historyRaw = rows.find((row) => row.field_key === PAU_GRADE_HISTORY_KEY)?.draft_text ?? null;
  const view = clientPauGradeView(parsePauGradeHistory(historyRaw));
  if (!view.ok) return null;
  const normalized = rows.map((row) => ({
    field_key: String(row.field_key ?? ""),
    draft_text: row.draft_text ?? null,
  }));
  const { currentHashes } = pauGradeContextFromAutosaves(normalized);
  const payload = buildPauGradeApiPayload({
    snapshot: view.snapshot,
    historyCount: view.historyCount,
    currentHashes,
  });
  return { snapshot: payload.snapshot, outOfDate: payload.outOfDate };
}