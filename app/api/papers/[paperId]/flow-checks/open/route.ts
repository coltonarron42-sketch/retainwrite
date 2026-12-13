import { NextResponse } from "next/server";
import { z } from "zod";
import {
  mergeIncrementalFlowAnalysis,
  reconcileFlowProgressForIncrementalRecheck,
  unchangedSentenceKeysInSections,
} from "@/lib/flow-checks/incremental-analysis";
import { parseFlowProgress } from "@/lib/flow-checks/progress";
import { buildFlowChecksSessionView } from "@/lib/server/flow-checks/build-session-view";
import {
  FLOW_CHECKS_PROGRESS_KEY,
  flowSentenceSlotKey,
  type FlowFlag,
  type LocatedSentence,
} from "@/lib/flow-checks/types";
import { hasSupabaseConfig } from "@/lib/env";
import { ensureUserPaper } from "@/lib/papers/account";
import { planFlowChecksOpen } from "@/lib/flow-checks/open-plan";
import { hashSectionSavedText, sectionTextHashes } from "@/lib/papers/section-text-hash";
import { readFlowAnalysis, writeFlowAnalysis, writeFlowProgress } from "@/lib/server/flow-checks/store";
import { flowPaperContextFromSaves } from "@/lib/server/flow-checks/paper-context";
import { attachCitationCoachingToAnalysis } from "@/lib/server/flow-checks/attach-citation-coaching";
import { runFlowAnalysis, runFlowAnalysisForSections } from "@/lib/server/flow-checks/run-analysis";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const bodySchema = z.object({
  mode: z.enum(["work", "review"]).optional(),
});

type Ctx = { params: Promise<{ paperId: string }> };

function sentenceTextHashes(sentences: LocatedSentence[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of sentences) {
    out[flowSentenceSlotKey(row)] = hashSectionSavedText(row.text);
  }
  return out;
}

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

  const { data: saves } = await supabase
    .from("paper_autosaves")
    .select("field_key, draft_text, updated_at")
    .eq("paper_id", paperId)
    .eq("user_id", user.id);

  const saveRows = saves ?? [];
  const sessionRow = saveRows.filter((row) => row.field_key === "loop_session")[0];
  let session: unknown = null;
  try {
    session = sessionRow?.draft_text ? JSON.parse(sessionRow.draft_text) : null;
  } catch {
    session = null;
  }
  const paperCtx = flowPaperContextFromSaves(session, saveRows);
  const { sentences, thesis, sectionKinds, sections, drafts } = paperCtx;
  const currentHashes = sectionTextHashes(sections, drafts);
  const currentSentenceHashes = sentenceTextHashes(sentences);

  let analysis = await readFlowAnalysis(paperId, user.id);
  let incrementalRecheck: {
    priorFlags: FlowFlag[];
    changedSectionKeys: string[];
    unchangedSentenceKeys: Set<string>;
  } | null = null;
  const openPlan = planFlowChecksOpen({ analysis, currentHashes });
  let planChanged = false;

  if (openPlan.kind === "full_initial") {
    analysis = await runFlowAnalysis({ sentences, thesis, sectionKinds }, { modelTimeoutMs: 8_000 });
    analysis = { ...analysis, sectionHashes: currentHashes, sentenceHashes: currentSentenceHashes };
    planChanged = true;
  } else if (openPlan.kind === "backfill_hashes") {
    analysis = { ...analysis!, sectionHashes: currentHashes, sentenceHashes: currentSentenceHashes };
    planChanged = true;
  } else if (openPlan.kind === "incremental") {
    const priorFlags = analysis!.flags;
    const unchangedSentenceKeys = unchangedSentenceKeysInSections(
      analysis!.sentenceHashes,
      currentSentenceHashes,
      openPlan.changedSectionKeys,
    );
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
      currentSentenceHashes,
      unchangedSentenceKeys,
      sentences,
    });
    incrementalRecheck = {
      priorFlags,
      changedSectionKeys: openPlan.changedSectionKeys,
      unchangedSentenceKeys,
    };
    planChanged = true;
  }

  const progressRow = saveRows.filter((row) => row.field_key === FLOW_CHECKS_PROGRESS_KEY)[0];
  let progress = parseFlowProgress(progressRow?.draft_text);

  if (!analysis) {
    return NextResponse.json({ error: "Flow analysis unavailable." }, { status: 500 });
  }

  const needsCitationAttach = planChanged || !analysis.citationCoachingAttached;
  if (needsCitationAttach) {
    const attached = await attachCitationCoachingToAnalysis({
      analysis,
      sentences,
      drafts,
      paperId,
      userId: user.id,
      saves: saveRows,
    });
    analysis = { ...attached, citationCoachingAttached: true };
    await writeFlowAnalysis(paperId, user.id, analysis);
  }

  if (incrementalRecheck) {
    progress = reconcileFlowProgressForIncrementalRecheck({
      progress,
      priorFlags: incrementalRecheck.priorFlags,
      mergedFlags: analysis.flags,
      changedSectionKeys: incrementalRecheck.changedSectionKeys,
      unchangedSentenceKeys: incrementalRecheck.unchangedSentenceKeys,
    });
    await writeFlowProgress(paperId, user.id, progress);
  }

  return NextResponse.json(
    await buildFlowChecksSessionView({
      userId: user.id,
      paperId,
      analysis,
      progress,
      sentences,
      mode: body.mode ?? "work",
    }),
  );
}