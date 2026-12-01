import type { ResumePointer } from "@/lib/papers/resume";
import { createClient } from "@/lib/supabase/server";

/** Mark the paper Ready without moving its stage, then the caller sends them to My Papers. */
export async function parkPaperReady(userId: string, paperId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.from("papers").select("id, resume").eq("id", paperId).eq("user_id", userId).maybeSingle();
  if (!data) return false;
  const prev = (data.resume && typeof data.resume === "object" ? data.resume : {}) as ResumePointer;
  const { error } = await supabase
    .from("papers")
    .update({
      resume: { ...prev, stage: 2, screen: "ready", at: Date.now() },
      updated_at: new Date().toISOString(),
    })
    .eq("id", paperId)
    .eq("user_id", userId);
  return !error;
}
