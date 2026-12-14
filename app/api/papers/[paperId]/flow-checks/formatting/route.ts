import { NextResponse } from "next/server";
import { z } from "zod";
import { evaluateFormattingComplete, markFormattingStageComplete } from "@/lib/flow-checks/formatting-stage";
import { flowFormattingContext } from "@/lib/flow-checks/flow-formatting-context";
import { confirmFormatting, completeFinalPass } from "@/lib/flow-checks/progress";
import { emptySectionLabelsFromSaves } from "@/lib/flow-checks/empty-sections";
import { buildFlowChecksSessionView } from "@/lib/server/flow-checks/build-session-view";
import { FLOW_CHECKS_PROGRESS_KEY } from "@/lib/flow-checks/types";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import { parseFlowProgress } from "@/lib/flow-checks/progress";
import { hasSupabaseConfig } from "@/lib/env";
import { ensureUserPaper } from "@/lib/papers/account";
import { loadPaperPortal } from "@/lib/papers/load";
import { mergeFormattingChoices } from "@/lib/flow-checks/formatting";
import { buildFormattingForPortal } from "@/lib/server/flow-checks/run-formatting";
import { readFlowAnalysis, readFlowFormatting, writeFlowFormatting } from "@/lib/server/flow-checks/store";
import { flowPaperContextFromSaves } from "@/lib/server/flow-checks/paper-context";
import { sourceTextCacheKey } from "@/lib/flow-checks/source-text";
import { mergeProvidedReadings } from "@/lib/stage1/reading-merge";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const bodySchema = z.object({
  readingDetails: z
    .array(
      z.object({
        title: z.string().max(240),
        author: z.string().max(120).optional(),
        year: z.string().max(12).optional(),
        url: z.string().max(500).optional(),
      }),
    )
    .optional(),
  uncertainPicks: z
    .array(
      z.object({
        sectionKey: z.string().max(80),
        sentenceIndex: z.number().int().min(0),
        readingTitle: z.string().max(240),
      }),
    )
    .optional(),
  headingDetails: z
    .object({
      studentName: z.string().max(120).optional(),
      instructorName: z.string().max(120).optional(),
      due: z.string().max(80).optional(),
    })
    .optional(),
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

  const { data: progressRow } = await supabase
    .from("paper_autosaves")
    .select("draft_text")
    .eq("paper_id", paperId)
    .eq("user_id", user.id)
    .eq("field_key", FLOW_CHECKS_PROGRESS_KEY)
    .maybeSingle();
  let progress = parseFlowProgress(progressRow?.draft_text);
  if (!progress.finalPassDone) {
    return NextResponse.json({ error: "Run formatting first." }, { status: 409 });
  }

  const portal = await loadPaperPortal(user.id, paperId);
  if (!portal) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (body.readingDetails?.length && portal.requirements) {
    const patches = body.readingDetails.map((row) => ({
      title: row.title,
      author: row.author,
      year: row.year,
      url: row.url,
      origin: "manual" as const,
    }));
    const merged = mergeProvidedReadings(portal.requirements.providedReadings.value ?? [], patches);
    const { data: row } = await supabase
      .from("assignments")
      .select("requirements")
      .eq("paper_id", paperId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (row?.requirements) {
      const requirements = row.requirements as Record<string, unknown>;
      const prior = (requirements.providedReadings as Record<string, unknown> | undefined) ?? {};
      const field = {
        ...prior,
        value: merged,
        confidence: typeof prior.confidence === "number" ? prior.confidence : 1,
        source: "student_entered",
        confirmed: true,
      };
      await supabase
        .from("assignments")
        .update({
          requirements: { ...requirements, providedReadings: field, providedSources: field },
          updated_at: new Date().toISOString(),
        })
        .eq("paper_id", paperId)
        .eq("user_id", user.id);
    }
    const savedField = {
      ...portal.requirements.providedReadings,
      value: merged,
      confidence: portal.requirements.providedReadings.confidence ?? 1,
      confirmed: true,
    };
    portal.requirements = {
      ...portal.requirements,
      providedReadings: savedField,
      providedSources: savedField,
    };
  }

  const { data: saves } = await supabase
    .from("paper_autosaves")
    .select("field_key, draft_text")
    .eq("paper_id", paperId)
    .eq("user_id", user.id);

  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name")
    .eq("user_id", user.id)
    .maybeSingle();
  const studentName = typeof profile?.display_name === "string" ? profile.display_name : null;

  const storedFormatting = await readFlowFormatting(paperId, user.id);
  const merged = mergeFormattingChoices(storedFormatting, {
    uncertainPicks: body.uncertainPicks,
    headingDetails: body.headingDetails,
  });
  const assignmentText = [portal.rawText, portal.paper.assignment_prompt ?? ""].filter(Boolean).join("\n");
  const portalStyle =
    portal.requirements?.citationStyle.value && portal.requirements.citationStyle.value !== "other"
      ? portal.requirements.citationStyle.value
      : portal.requirements?.citationStyleOther || portal.paper.citation_style;
  const fmtCtx = flowFormattingContext({
    progress,
    requirements: portal.requirements,
    assignmentText,
    formattingRules: portal.requirements?.formattingRules.value ?? null,
    portalCitationStyle: portalStyle,
  });
  const { formatting, sourceTextCache } = await buildFormattingForPortal(portal, studentName, {
    saves: saves ?? [],
    paperId,
    userId: user.id,
    citationOverrides: merged.citationOverrides,
    readingDetailPatches: body.readingDetails,
    headingDetailPatches: merged.headingDetailPatches,
    citationStyleOverride: fmtCtx.style,
    applyTitlePage: fmtCtx.apply.titlePage,
    applyInTextCitations: fmtCtx.apply.inTextCitations,
    applyBibliography: fmtCtx.apply.bibliography,
  });
  const complete = evaluateFormattingComplete(formatting, fmtCtx.plan);
  progress = markFormattingStageComplete(progress, complete);
  if (complete) {
    progress = confirmFormatting(completeFinalPass(progress));
  }
  await supabase.from("paper_autosaves").upsert(
    {
      paper_id: paperId,
      user_id: user.id,
      field_key: FLOW_CHECKS_PROGRESS_KEY,
      draft_text: JSON.stringify(progress),
      submitted: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "paper_id,field_key" },
  );
  if (complete) {
    await writeFlowFormatting(paperId, user.id, formatting);
    await supabase.from("paper_autosaves").upsert(
      {
        paper_id: paperId,
        user_id: user.id,
        field_key: sourceTextCacheKey(paperId),
        draft_text: JSON.stringify(sourceTextCache),
        submitted: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "paper_id,field_key" },
    );
  }

  const analysis = await readFlowAnalysis(paperId, user.id);
  if (!analysis) return NextResponse.json({ error: "Analysis missing" }, { status: 409 });
  const sessionRow = (saves ?? []).find((row) => row.field_key === "loop_session");
  let session: unknown = null;
  try {
    session = sessionRow?.draft_text ? JSON.parse(sessionRow.draft_text) : null;
  } catch {
    session = null;
  }
  const paperCtx = flowPaperContextFromSaves(session, saves ?? []);
  const sentences = flattenPaperSentences({ sections: paperCtx.sections, drafts: paperCtx.drafts });

  return NextResponse.json(
    await buildFlowChecksSessionView({
      emptySections: emptySectionLabelsFromSaves(saves ?? []),
      userId: user.id,
      paperId,
      analysis,
      progress,
      sentences,
      mode: "work",
    }),
  );
}