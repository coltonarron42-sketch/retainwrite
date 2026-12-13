import { after, NextResponse } from "next/server";
import { ensureGhostScript, ghostInputFor } from "@/lib/server/ghost/store";
import {
  classifyStartingPoint,
  IDEAS_CHECK_ID,
  ideasSaid,
} from "@/lib/stage1/starting-point";
import { z } from "zod";
import { assignmentRequirementsSchema } from "@/lib/assignment/schema";
import { computeStyleMetrics } from "@/lib/style/metrics";
import { buildVoiceCorpus, collectVoicePieces } from "@/lib/style/voice-capture";
import { refreshVoiceProfile } from "@/lib/server/voice/capture";
import { getDemoSession } from "@/lib/demo/session-server";
import { hasSupabaseConfig } from "@/lib/env";
import { logSessionEvent } from "@/lib/session-events";
import { createClient } from "@/lib/supabase/server";
import { wordCount } from "@/lib/utils";
import {
  readPaperContext,
  writePaperContext,
} from "@/lib/server/paper-context/store";

export const runtime = "nodejs";
/** Ghost script runs in after() once the response has gone. */
export const maxDuration = 800;

const answerSchema = z.object({
  questionId: z.string(),
  questionText: z.string(),
  kind: z.string(),
  answerText: z.string(),
  /** Legacy flag; every answer feeds the background voice profile. */
  isVoiceSample: z.boolean().optional(),
});

const bodySchema = z.object({
  requirements: assignmentRequirementsSchema,
  answers: z.array(answerSchema).default([]),
  leads: z.array(z.record(z.string(), z.unknown())).optional(),
  /** Legacy; ignored (PC-32). */
  keepBaseline: z.boolean().optional(),
  useInterestProfile: z.boolean().optional(),
  storyAngle: z
    .object({
      text: z.string().min(1),
      source: z.enum(["ai", "student"]),
    })
    .optional(),
});

type Ctx = { params: Promise<{ paperId: string }> };

/**
 * Persist voice/style profile, paper context, ghost script, and stage progress.
 */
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

  const requirements = body.requirements;
  const stance = body.answers.filter((a) => a.questionId === "stance_early")[0];

  const sample = buildVoiceCorpus(
    collectVoicePieces({
      intake: body.answers.map((a) => ({
        questionId: a.questionId,
        kind: a.kind,
        text: a.answerText,
      })),
    }),
  ).text;
  const metrics = computeStyleMetrics(sample);

  await logSessionEvent({
    paperId,
    stage: 1,
    event: "stage1_complete",
    detail: {
      voiceWords: wordCount(sample),
      background: true,
      leadCount: body.leads?.length ?? 0,
      useInterestProfile: body.useInterestProfile ?? true,
    },
  });

  const stage2Url = `/app/papers/${paperId}/chat?mode=coach`;

  const demo = await getDemoSession();
  if (demo || !hasSupabaseConfig()) {
    return NextResponse.json({
      ok: true,
      demo: true,
      stage2Url,
      styleMetrics: metrics,
      originalThesis: stance?.answerText ?? "",
    });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: current } = await supabase
    .from("papers")
    .select("current_stage")
    .eq("id", paperId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!current) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  let pctx = await readPaperContext(supabase, paperId);
  let startingIdeas = "";
  if (pctx.northstar) {
    const said = (id: string) =>
      [...body.answers]
        .reverse()
        .filter((a) => a.questionId === id && a.answerText.trim())[0]
        ?.answerText.trim() ?? null;
    const point = classifyStartingPoint({
      ideas:
        ideasSaid(body.answers).ideas ??
        said(IDEAS_CHECK_ID) ??
        said("decision_pick") ??
        said("stance_early"),
      followUp: ideasSaid(body.answers).followUp ?? said("decision_why"),
      lostAtStart: pctx.lostAtStart,
      hasReading: Boolean(pctx.readings?.length),
      materialAnswer: said("material_check"),
    });
    startingIdeas = point.ideas ?? "";
    if (point.kind !== "no_clue") {
      pctx = await writePaperContext(supabase, paperId, user.id, (p) => ({
        ...p,
        startingPoint: point,
      }));
    }
    const uid = user.id;
    const ghostCtx = pctx;
    after(async () => {
      try {
        const input = await ghostInputFor(
          supabase,
          paperId,
          ghostCtx,
          requirements,
        );
        await ensureGhostScript(supabase, paperId, uid, input, "stage1_complete");
      } catch (e) {
        console.warn("[ghost] after error", {
          name: (e as Error)?.name ?? "error",
        });
      }
    });
  }

  const now = new Date().toISOString();
  const nextStage = Math.max((current.current_stage as number | null) ?? 1, 2);

  await Promise.all([
    refreshVoiceProfile(supabase, paperId, user.id, {
      reason: "stage1_complete",
      extra: body.answers.map((a) => ({
        questionId: a.questionId,
        kind: a.kind,
        text: a.answerText,
      })),
    }),
    supabase.from("stage_progress").upsert([
      {
        paper_id: paperId,
        user_id: user.id,
        stage: 1,
        status: "complete",
        completed_at: now,
        data: {
          useInterestProfile: body.useInterestProfile ?? true,
          originalThesis: stance?.answerText ?? startingIdeas,
          storyAngle: body.storyAngle ?? null,
          startingPoint: pctx.startingPoint?.kind ?? null,
        },
      },
      {
        paper_id: paperId,
        user_id: user.id,
        stage: 2,
        status: "in_progress",
        data: {
          storyAngle: body.storyAngle ?? null,
          originalThesis: stance?.answerText ?? startingIdeas,
        },
      },
    ]),
    supabase
      .from("papers")
      .update({ current_stage: nextStage, updated_at: now })
      .eq("id", paperId)
      .eq("user_id", user.id),
  ]);

  return NextResponse.json({
    ok: true,
    stage2Url,
    styleMetrics: metrics,
    originalThesis: stance?.answerText ?? startingIdeas,
  });
}
