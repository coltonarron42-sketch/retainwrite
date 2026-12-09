import { NextResponse } from "next/server";
import { z } from "zod";
import { draftCitationCoachMessage } from "@/lib/coaching/citation-coaching";
import { hasSupabaseConfig } from "@/lib/env";
import { loadPaperPortal } from "@/lib/papers/load";
import { paperDraftsFromRows } from "@/lib/papers/draft-box";
import { intakeSourceChecksByUrl } from "@/lib/intake/reading-source-check-sync";
import { readIntakeSourceCheckCacheFromSaves } from "@/lib/intake/source-check-types";
import { readingsFromRequirements } from "@/lib/server/flow-checks/run-formatting";
import { persistSourceTextCache } from "@/lib/server/flow-checks/persist-source-text-cache";
import { resolveSourceTextsForCoaching } from "@/lib/server/flow-checks/resolve-source-texts";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 60;

const bodySchema = z.object({
  sectionKey: z.string().max(80),
  sentence: z.string().max(4000),
  sourceIdeaIds: z.array(z.string().max(120)).max(20).optional(),
});

type Ctx = { params: Promise<{ paperId: string }> };

export async function POST(request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  if (!z.string().uuid().safeParse(paperId).success) {
    return NextResponse.json({ error: "Invalid paper id" }, { status: 400 });
  }
  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  if (!hasSupabaseConfig()) {
    return NextResponse.json({ message: null });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const portal = await loadPaperPortal(user.id, paperId);
  if (!portal) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data: saves } = await supabase
    .from("paper_autosaves")
    .select("field_key, draft_text")
    .eq("paper_id", paperId)
    .eq("user_id", user.id);

  const drafts = paperDraftsFromRows(saves ?? []);
  const paperText = Object.values(drafts).join("\n\n");
  const readings = readingsFromRequirements(portal.requirements);
  const resolved = await resolveSourceTextsForCoaching({
    paperId,
    readings,
    saves: saves ?? [],
  });
  const message = draftCitationCoachMessage({
    sentence: body.sentence,
    readings,
    sourceTexts: resolved.sourceTexts,
    citationStyle: portal.requirements?.citationStyle?.value ?? null,
    sourceIdeaIds: body.sourceIdeaIds,
    paperText,
    intakeChecksByUrl: intakeSourceChecksByUrl(readIntakeSourceCheckCacheFromSaves(saves ?? [], paperId)),
  });

  if (resolved.cacheGrew) {
    void persistSourceTextCache(supabase, { paperId, userId: user.id, cache: resolved.cache });
  }

  return NextResponse.json({ message });
}