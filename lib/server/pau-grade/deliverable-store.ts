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

export async function writePauGradeDeliverable(
  paperId: string,
  userId: string,
  record: PauGradeDeliverableRecord,
): Promise<void> {
  if (!hasSupabaseConfig()) return;
  const supabase = await createClient();
  await supabase.from("paper_autosaves").upsert(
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
}