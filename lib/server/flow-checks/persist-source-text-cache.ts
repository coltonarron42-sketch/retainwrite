import "server-only";

import { sourceTextCacheKey, type SourceTextCache } from "@/lib/flow-checks/source-text";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export async function persistSourceTextCache(
  supabase: Supabase,
  input: { paperId: string; userId: string; cache: SourceTextCache },
): Promise<void> {
  const payload = JSON.stringify(input.cache);
  await supabase.from("paper_autosaves").upsert(
    {
      paper_id: input.paperId,
      user_id: input.userId,
      field_key: sourceTextCacheKey(input.paperId),
      draft_text: payload,
      submitted: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "paper_id,field_key" },
  );
}