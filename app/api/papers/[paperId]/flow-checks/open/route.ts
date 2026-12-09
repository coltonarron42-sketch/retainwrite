import { NextResponse } from "next/server";
import { z } from "zod";
import {
  mergeIncrementalFlowAnalysis,
  reconcileFlowProgressForIncrementalRecheck,
} from "@/lib/flow-checks/incremental-analysis";
import { parseFlowProgress } from "@/lib/flow-checks/progress";
import { buildFlowSessionView } from "@/lib/flow-checks/session-view";
import { FLOW_CHECKS_PROGRESS_KEY } from "@/lib/flow-checks/types";
import { hasSupabaseConfig } from "@/lib/env";
import { ensureUserPaper } from "@/lib/papers/account";
import { planFlowChecksOpen } from "@/lib/flow-checks/open-plan";
import { sectionTextHashes } from "@/lib/papers/section-text-hash";
import { readFlowAnalysis, readFlowFormatting, writeFlowAnalysis, writeFlowProgress } from "@/lib/server/flow-checks/store";
import { flowPaperContextFromSaves } from "@/lib/server/flow-checks/paper-context";
import { attachCitationCoachingToAnalysis } from "@/lib/server/flow-checks/attach-citation-coaching";
import { runFlowAnalysis, runFlowAnalysisForSections } from "@/lib/server/flow-checks/run-analysis";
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

  let session: unknown = null;
  try {
    session = sessionRow?.draft_text ? JSON.parse(sessionRow.draft_text) : null;
  } catch {
    session = null;
  }
  const paperCtx = flowPaperContextFromSaves(session, saves ?? []);
  const { sentences, thesis, sectionKinds, sections, drafts } = paperCtx;
  const currentHashes = sectionTextHashes(sections, drafts);

  let analysis = await readFlowAnalysis(paperId, user.id);
  let progressWrite: ReturnType<typeof parseFlowProgress> | null = null;
  const openPlan = planFlowChecksOpen({ analysis, currentHashes });

  if (openPlan.kind === "full_initial") {
    analysis = await runFlowAnalysis({ sentences, thesis, sectionKinds }, { modelTimeoutMs: 8_000 });
    analysis = { ...analysis, sectionHashes: currentHashes };
    await writeFlowAnalysis(paperId, user.id, analysis);
  } else if (openPlan.kind === "backfill_hashes") {
    analysis = { ...analysis!, sectionHashes: currentHashes };
    await writeFlowAnalysis(paperId, user.id, analysis);
  } else if (openPlan.kind === "incremental") {
    const priorFlags = analysis!.flags;
    const newFlags = await runFlowAnalysisForSections(
      { sentences, thesis, sectionKinds },
      openPlan.changedSectionKeys,
      { modelTimeoutMs: 8_000 },
    );
    analysis = mergeIncrementalFlowAnalysis({
      prior: analysis!,
      newFlags,
      changedSectionKeys: openPlan.changedSectionKeys,
      currentHashes,
      sentences,
    });
    const progressRow = (saves ?? []).find((row) => row.field_key === FLOW_CHECKS_PROGRESS_KEY);
    const progress = parseFlowProgress(progressRow?.draft_text);
    progressWrite = reconcileFlowProgressForIncrementalRecheck({
      progress,
      priorFlags,
      mergedFlags: analysis.flags,
      changedSectionKeys: openPlan.changedSectionKeys,
    });
    await writeFlowAnalysis(paperId, user.id, analysis);
    await writeFlowProgress(paperId, user.id, progressWrite);
  }

  const progressRow = (saves ?? []).find((row) => row.field_key === FLOW_CHECKS_PROGRESS_KEY);
  const progress = progressWrite ?? parseFlowProgress(progressRow?.draft_text);

  if (!analysis) {
    return NextResponse.json({ error: "Flow analysis unavailable." }, { status: 500 });
  }

  analysis = await attachCitationCoachingToAnalysis({
    analysis,
    sentences,
    drafts,
    paperId,
    userId: user.id,
    saves: saves ?? [],
  });
  await writeFlowAnalysis(paperId, user.id, analysis);

  const formatting = progress.formattingConfirmed ? await readFlowFormatting(paperId, user.id) : null;
  return NextResponse.json(
    buildFlowSessionView({
      analysis,
      progress,
      sentences,
      mode: body.mode ?? "work",
      formatting,
      paperId,
    }),
  );
}