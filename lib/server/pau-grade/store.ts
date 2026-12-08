import "server-only";

import { parsePauGradeHistory } from "@/lib/pau-grade/history";
import type { PauGradeHistory, PauGradeSnapshot } from "@/lib/pau-grade/types";
import { PAU_GRADE_HISTORY_KEY } from "@/lib/pau-grade/types";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export async function readPauGradeHistory(paperId: string, userId: string): Promise<PauGradeHistory> {
  if (!hasSupabaseConfig()) return { v: 1, snapshots: [] };
  const supabase = await createClient();
  const { data } = await supabase
    .from("paper_autosaves")
    .select("draft_text")
    .eq("paper_id", paperId)
    .eq("user_id", userId)
    .eq("field_key", PAU_GRADE_HISTORY_KEY)
    .maybeSingle();
  return parsePauGradeHistory(data?.draft_text);
}

export async function appendPauGradeSnapshot(
  paperId: string,
  userId: string,
  snapshot: PauGradeSnapshot,
): Promise<PauGradeHistory> {
  const history = await readPauGradeHistory(paperId, userId);
  const next: PauGradeHistory = { v: 1, snapshots: [...history.snapshots, snapshot] };
  if (!hasSupabaseConfig()) return next;
  const supabase = await createClient();
  await supabase.from("paper_autosaves").upsert(
    {
      paper_id: paperId,
      user_id: userId,
      field_key: PAU_GRADE_HISTORY_KEY,
      draft_text: JSON.stringify(next),
      submitted: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "paper_id,field_key" },
  );
  return next;
}