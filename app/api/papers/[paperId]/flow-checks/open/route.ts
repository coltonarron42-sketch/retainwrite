import { NextResponse } from "next/server";
import { z } from "zod";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import { parseFlowProgress } from "@/lib/flow-checks/progress";
import { buildFlowSessionView } from "@/lib/flow-checks/session-view";
import { FLOW_CHECKS_PROGRESS_KEY } from "@/lib/flow-checks/types";
import { hasSupabaseConfig } from "@/lib/env";
import { ensureUserPaper } from "@/lib/papers/account";
import { paperDraftsFromRows } from "@/lib/papers/draft-box";
import { portalSections } from "@/lib/papers/load";
import { readFlowAnalysis, writeFlowAnalysis } from "@/lib/server/flow-checks/store";
import { runFlowAnalysis } from "@/lib/server/flow-checks/run-analysis";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const bodySchema = z.object({
  mode: z.enum(["work", "review"]).optional(),
});

type Ctx = { params: Promise<{ paperId: string }> };

export async function POST(request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  if (!z.string().uuid().safeParse(paperId).success) {
    return NextResponse.json({ error: "Invalid paper id" }, { status: 400 });
  }
  let body: z.infer<typeof bodySchema> = {};
  try {
    const raw = await request.json().catch(() => ({}));
    body = bodySchema.parse(raw);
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
  if (!ensured.ok) return NextResponse.json({ error: ensured.error }, { status: ensured.status });

  const [{ data: saves }, { data: sessionRow }] = await Promise.all([
    supabase
      .from("paper_autosaves")
      .select("field_key, draft_text")
      .eq("paper_id", paperId)
      .eq("user_id", user.id),
    supabase
      .from("paper_autosaves")
      .select("draft_text")
      .eq("paper_id", paperId)
      .eq("user_id", user.id)
      .eq("field_key", "loop_session")
      .maybeSingle(),
  ]);

  const drafts = paperDraftsFromRows(saves ?? []);
  let session: unknown = null;
  try {
    session = sessionRow?.draft_text ? JSON.parse(sessionRow.draft_text) : null;
  } catch {
    session = null;
  }
  const parsed = portalSections(session);
  const sections = parsed.sections
    .filter((s) => s.status === "confirmed")
    .map((s) => ({
      key: s.key,
      title: (s.skeletonTitle || s.title).replace(/\s+/g, " ").trim(),
      kind: s.kind,
      status: s.status,
      ideas: s.ideas,
    }));
  const thesis = parsed.sections.find((s) => s.kind === "intro")?.ideas?.find((idea) => idea.trim()) ?? "";

  const sentences = flattenPaperSentences({ sections, drafts });
  let analysis = await readFlowAnalysis(paperId, user.id);
  if (!analysis) {
    analysis = await runFlowAnalysis({ sentences, thesis });
    await writeFlowAnalysis(paperId, user.id, analysis);
  }

  const progressRow = (saves ?? []).find((row) => row.field_key === FLOW_CHECKS_PROGRESS_KEY);
  const progress = parseFlowProgress(progressRow?.draft_text);

  return NextResponse.json(
    buildFlowSessionView({
      analysis,
      progress,
      sentences,
      mode: body.mode ?? "work",
    }),
  );
}