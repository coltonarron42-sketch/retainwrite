import "server-only";

import { AI_CHECKER_CLAIM_MARKER_KEY } from "@/lib/ai-checker/claim-markers";
import { claimRedirectFromAutosaves } from "@/lib/ai-checker/claim-redirect";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Read-only: most recently updated checker-claimed paper for this user. */
export async function latestAiCheckerClaimRedirectForUser(
  supabase: Supabase,
  userId: string,
): Promise<string | null> {
  const { data: markerRow, error: markerError } = await supabase
    .from("paper_autosaves")
    .select("paper_id")
    .eq("user_id", userId)
    .eq("field_key", AI_CHECKER_CLAIM_MARKER_KEY)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (markerError || !markerRow?.paper_id) return null;

  const paperId = String(markerRow.paper_id);
  const { data: paper } = await supabase
    .from("papers")
    .select("id")
    .eq("id", paperId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!paper?.id) return null;

  const { data: saves, error: savesError } = await supabase
    .from("paper_autosaves")
    .select("field_key, draft_text")
    .eq("paper_id", paperId)
    .eq("user_id", userId);
  if (savesError) return null;

  return claimRedirectFromAutosaves(paperId, saves ?? []);
}