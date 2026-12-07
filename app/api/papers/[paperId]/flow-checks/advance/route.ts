import { NextResponse } from "next/server";
import { z } from "zod";
import { replaceSectionSentence } from "@/lib/flow-checks/fix";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import {
  completeFinalPass,
  markFlag,
  nextUnresolvedFlag,
  parseFlowProgress,
} from "@/lib/flow-checks/progress";
import { buildFlowSessionView } from "@/lib/flow-checks/session-view";
import { FLOW_CHECKS_PROGRESS_KEY, PAU_GRADE_SCREEN } from "@/lib/flow-checks/types";
import { FLOW_CHECKS_SCREEN } from "@/lib/drafting/write-order";
import { studentDraftText } from "@/lib/drafting/write-order";
import { hasSupabaseConfig } from "@/lib/env";
import { ensureUserPaper } from "@/lib/papers/account";
import { sectionContentKey, paperDraftsFromRows } from "@/lib/papers/draft-box";
import { portalSections } from "@/lib/papers/load";
import { readFlowAnalysis } from "@/lib/server/flow-checks/store";
import { runFlowAnalysis } from "@/lib/server/flow-checks/run-analysis";
import { writeFlowAnalysis } from "@/lib/server/flow-checks/store";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const bodySchema = z.object({
  action: z.enum(["fix", "skip", "final_pass_done", "grade"]),
  flagId: z.string().max(120).optional(),
  text: z.string().max(4000).optional(),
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
  if (!ensured.ok) return NextResponse.json({ error: ensured.error }, { status: ensured.status });

  const { data: paper } = await supabase
    .from("papers")
    .select("current_stage, resume")
    .eq("id", paperId)
    .eq("user_id", user.id)
    .maybeSingle();
  const paperStage = (paper?.current_stage as number | null) ?? 5;

  const { data: saves } = await supabase
    .from("paper_autosaves")
    .select("field_key, draft_text")
    .eq("paper_id", paperId)
    .eq("user_id", user.id);

  const drafts = paperDraftsFromRows(saves ?? []);
  const sessionRow = (saves ?? []).find((row) => row.field_key === "loop_session");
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
  let progress = parseFlowProgress(progressRow?.draft_text);

  if (body.action === "grade") {
    await supabase
      .from("papers")
      .update({
        resume: { stage: paperStage, screen: PAU_GRADE_SCREEN },
        updated_at: new Date().toISOString(),
      })
      .eq("id", paperId)
      .eq("user_id", user.id);
    return NextResponse.json({ ok: true, href: `/app/papers/${paperId}/pau-grade` });
  }

  if (body.action === "final_pass_done") {
    progress = completeFinalPass(progress);
  } else {
    const flag =
      (body.flagId && analysis.flags.find((row) => row.id === body.flagId)) ||
      nextUnresolvedFlag(analysis.flags, progress);
    if (!flag) {
      return NextResponse.json(buildFlowSessionView({ analysis, progress, sentences, mode: "work" }));
    }
    if (body.action === "fix") {
      const replacement = body.text?.trim();
      if (!replacement) return NextResponse.json({ error: "Missing text" }, { status: 400 });
      const sectionText = studentDraftText(drafts, flag.sectionKey);
      const updated = replaceSectionSentence(sectionText, flag.sentenceIndex, replacement);
      const fieldKey = sectionContentKey(flag.sectionKey);
      await supabase.from("paper_autosaves").upsert(
        {
          paper_id: paperId,
          user_id: user.id,
          field_key: fieldKey,
          draft_text: updated,
          submitted: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "paper_id,field_key" },
      );
      drafts[flag.sectionKey] = updated;
    }
    progress = markFlag(progress, flag.id, body.action === "fix" ? "fixed" : "skipped");
  }

  const now = new Date().toISOString();
  await supabase.from("paper_autosaves").upsert(
    {
      paper_id: paperId,
      user_id: user.id,
      field_key: FLOW_CHECKS_PROGRESS_KEY,
      draft_text: JSON.stringify(progress),
      submitted: true,
      updated_at: now,
    },
    { onConflict: "paper_id,field_key" },
  );
  await supabase
    .from("papers")
    .update({
      resume: { stage: paperStage, screen: FLOW_CHECKS_SCREEN },
      updated_at: now,
    })
    .eq("id", paperId)
    .eq("user_id", user.id);

  const refreshedSentences = flattenPaperSentences({ sections, drafts: { ...drafts } });
  return NextResponse.json(
    buildFlowSessionView({
      analysis,
      progress,
      sentences: refreshedSentences,
      mode: "work",
    }),
  );
}