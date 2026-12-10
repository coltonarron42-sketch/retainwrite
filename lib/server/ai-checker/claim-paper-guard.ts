import "server-only";

import { AI_CHECKER_CLAIM_STAGE_FLAG, loopSessionMarksAiCheckerClaim } from "@/lib/ai-checker/claim-markers";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export { AI_CHECKER_CLAIM_STAGE_FLAG, loopSessionMarksAiCheckerClaim };

export async function paperEligibleForAiCheckerClaim(
  supabase: Supabase,
  userId: string,
  paperId: string,
): Promise<{ ok: true; kind: "new" | "resume" } | { ok: false }> {
  const { data: paper } = await supabase
    .from("papers")
    .select("id")
    .eq("id", paperId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!paper?.id) return { ok: true, kind: "new" };

  const [{ data: loopRow }, { data: stageRow }] = await Promise.all([
    supabase
      .from("paper_autosaves")
      .select("draft_text")
      .eq("paper_id", paperId)
      .eq("user_id", userId)
      .eq("field_key", "loop_session")
      .maybeSingle(),
    supabase
      .from("stage_progress")
      .select("data")
      .eq("paper_id", paperId)
      .eq("user_id", userId)
      .eq("stage", 4)
      .maybeSingle(),
  ]);

  const loopText = loopRow?.draft_text ?? null;
  const staged = (stageRow?.data as { aiCheckerClaim?: boolean } | null)?.aiCheckerClaim === true;
  const checkerLoop = loopSessionMarksAiCheckerClaim(loopText);
  if (checkerLoop || staged) return { ok: true, kind: "resume" };
  if (loopText) return { ok: false };
  return { ok: true, kind: "resume" };
}