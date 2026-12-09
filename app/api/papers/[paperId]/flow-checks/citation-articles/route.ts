import { NextResponse } from "next/server";
import { z } from "zod";
import { runCitationArticleSearch } from "@/lib/flow-checks/citation-article-search";
import {
  appendCitationArticleSearchStamp,
  citationArticleSearchAllowed,
  citationArticleSearchLogKey,
} from "@/lib/flow-checks/citation-article-rate-limit";
import { hasSupabaseConfig } from "@/lib/env";
import { loadPaperPortal } from "@/lib/papers/load";
import { ensureUserPaper } from "@/lib/papers/account";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const bodySchema = z.object({
  sentence: z.string().min(8).max(2000),
  flagId: z.string().max(120).optional(),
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
    return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const ensured = await ensureUserPaper(supabase, user.id, paperId);
  if (!ensured) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const portal = await loadPaperPortal(user.id, paperId);
  if (!portal) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const logKey = citationArticleSearchLogKey(paperId);
  const { data: logRow } = await supabase
    .from("paper_autosaves")
    .select("draft_text")
    .eq("paper_id", paperId)
    .eq("user_id", user.id)
    .eq("field_key", logKey)
    .maybeSingle();
  if (!citationArticleSearchAllowed(logRow?.draft_text ?? null)) {
    return NextResponse.json(
      {
        error: "search_limit",
        message: "You've hit the limit of article searches for this paper for now. Try again in a little while.",
        articles: [],
      },
      { status: 429 },
    );
  }

  const topic =
    portal.requirements?.topic?.value ??
    portal.requirements?.promptQuestion?.value ??
    portal.paper.title ??
    "";
  const style = portal.requirements?.citationStyle?.value ?? portal.paper.citation_style ?? null;

  const result = await runCitationArticleSearch({
    sentence: body.sentence,
    topic,
    citationStyle: style,
  });

  const nextLog = appendCitationArticleSearchStamp(logRow?.draft_text ?? null);
  await supabase.from("paper_autosaves").upsert(
    {
      paper_id: paperId,
      user_id: user.id,
      field_key: logKey,
      draft_text: nextLog,
      submitted: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "paper_id,field_key" },
  );

  return NextResponse.json({
    ok: true,
    flagId: body.flagId ?? null,
    message: result.message,
    articles: result.articles,
  });
}