import "server-only";

import {
  PAU_GRADE_DELIVERABLE_KEY,
  parsePauGradeDeliverable,
  type PauGradeDeliverableRecord,
} from "@/lib/pau-grade/deliverable-types";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export async function readPauGradeDeliverable(
  paperId: string,
  userId: string,
): Promise<PauGradeDeliverableRecord | null> {
  if (!hasSupabaseConfig()) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("paper_autosaves")
    .select("draft_text")
    .eq("paper_id", paperId)
    .eq("user_id", userId)
    .eq("field_key", PAU_GRADE_DELIVERABLE_KEY)
    .maybeSingle();
  return parsePauGradeDeliverable(data?.draft_text);
}

/**
 * User-scoped client (RLS `paper_autosaves_own`: auth.uid() = user_id).
 * Conflict target matches unique (paper_id, field_key). The error is returned;
 * a failed upsert must not be treated as a stored file.
 */
export async function writePauGradeDeliverable(
  paperId: string,
  userId: string,
  record: PauGradeDeliverableRecord,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!hasSupabaseConfig()) return { ok: false, error: "Supabase is not configured" };
  const supabase = await createClient();
  const { error } = await supabase.from("paper_autosaves").upsert(
    {
      paper_id: paperId,
      user_id: userId,
      field_key: PAU_GRADE_DELIVERABLE_KEY,
      draft_text: JSON.stringify(record),
      submitted: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "paper_id,field_key" },
  );
  if (error) return { ok: false, error: error.message || "Could not store the hand-graded export" };
  return { ok: true };
}