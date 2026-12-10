import "server-only";

import {
  AI_CHECKER_CLAIM_MARKER_KEY,
  AI_CHECKER_CLAIM_STAGE_FLAG,
  loopSessionMarksAiCheckerClaim,
  parseAiCheckerClaimMarker,
} from "@/lib/ai-checker/claim-markers";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export { AI_CHECKER_CLAIM_STAGE_FLAG, loopSessionMarksAiCheckerClaim };

export async function paperEligibleForAiCheckerClaim(
  supabase: Supabase,
  userId: string,
  claimToken: string,
): Promise<{ ok: true; kind: "new" | "resume" } | { ok: false }> {
  const { data: paper } = await supabase
    .from("papers")
    .select("id")
    .eq("id", claimToken)
    .eq("user_id", userId)
    .maybeSingle();
  if (!paper?.id) return { ok: true, kind: "new" };

  const [{ data: markerRow }, { data: loopRow }, { data: anyStage }, { data: stage4Row }, { data: assignment }] =
    await Promise.all([
      supabase
        .from("paper_autosaves")
        .select("draft_text")
        .eq("paper_id", claimToken)
        .eq("user_id", userId)
        .eq("field_key", AI_CHECKER_CLAIM_MARKER_KEY)
        .maybeSingle(),
      supabase
        .from("paper_autosaves")
        .select("draft_text")
        .eq("paper_id", claimToken)
        .eq("user_id", userId)
        .eq("field_key", "loop_session")
        .maybeSingle(),
      supabase
        .from("stage_progress")
        .select("stage")
        .eq("paper_id", claimToken)
        .eq("user_id", userId)
        .limit(1)
        .maybeSingle(),
      supabase
        .from("stage_progress")
        .select("data")
        .eq("paper_id", claimToken)
        .eq("user_id", userId)
        .eq("stage", 4)
        .maybeSingle(),
      supabase
        .from("assignments")
        .select("paper_id")
        .eq("paper_id", claimToken)
        .eq("user_id", userId)
        .maybeSingle(),
    ]);

  const marker = parseAiCheckerClaimMarker(markerRow?.draft_text ?? null);
  if (marker?.claimToken === claimToken) return { ok: true, kind: "resume" };

  const loopText = loopRow?.draft_text ?? null;
  const stage4Flag =
    (stage4Row?.data as { aiCheckerClaim?: boolean } | null)?.aiCheckerClaim === true;
  if (loopSessionMarksAiCheckerClaim(loopText) && stage4Flag) {
    return { ok: true, kind: "resume" };
  }

  if (!loopText && anyStage?.stage == null && !assignment?.paper_id) {
    return { ok: true, kind: "resume" };
  }

  if (loopText && !loopSessionMarksAiCheckerClaim(loopText)) {
    return { ok: false };
  }

  return { ok: false };
}