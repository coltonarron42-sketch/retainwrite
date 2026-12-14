import { after, NextResponse } from "next/server";
import { ensureGhostScript, ghostInputFor } from "@/lib/server/ghost/store";
import { kickShape } from "@/lib/server/skeleton/ghost";
import {
  classifyStartingPoint,
  IDEAS_CHECK_ID,
  ideasSaid,
} from "@/lib/stage1/starting-point";
import { z } from "zod";
import { requirementsWithTrustedInstructor } from "@/lib/assignment/instructor";
import { formatLengthLabel } from "@/lib/assignment/pages-to-words";
import { proposeProvisionalTitle } from "@/lib/assignment/paper-title";
import { assignmentRequirementsSchema } from "@/lib/assignment/schema";
import { clipWords } from "@/lib/copy/clip";
import { computeStyleMetrics } from "@/lib/style/metrics";
import { buildVoiceCorpus, collectVoicePieces } from "@/lib/style/voice-capture";
import { refreshVoiceProfile } from "@/lib/server/voice/capture";
import { getDemoSession } from "@/lib/demo/session-server";
import { hasSupabaseConfig } from "@/lib/env";
import { coerceDueDate } from "@/lib/papers/funding";
import type { SharedDocumentOp } from "@/lib/papers/shared-document";
import { logSessionEvent } from "@/lib/session-events";
import { buildInitialOutlineFromAssignment } from "@/lib/skeleton/intake-outline";
import { createClient } from "@/lib/supabase/server";
import { wordCount } from "@/lib/utils";
import { appendConversationTurns } from "@/lib/server/memory/paper-memory-store";
import { generateIntakeOpening } from "@/lib/server/paper-context/intake-opening";
import {
  readPaperContext,
  writePaperContext,
} from "@/lib/server/paper-context/store";
import {
  loadSharedDocument,
  patchSharedDocument,
} from "@/lib/server/papers/shared-document-store";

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
  autoStart: z.boolean().optional(),
  rawText: z.string().max(200_000).optional(),
  sentText: z.string().max(40_000).optional(),
  sentFiles: z.array(z.string().min(1).max(255)).max(15).optional(),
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
    if (body.autoStart) {
      const sheetText = body.rawText ?? "";
      const cleaned = requirementsWithTrustedInstructor(requirements, sheetText);
      const outlineSections = buildInitialOutlineFromAssignment({
        requirements: cleaned,
        rawText: sheetText,
      });
      const opening = await generateIntakeOpening({
        requirements: cleaned,
        rawText: sheetText,
        outlineSections,
      });
      const title =
        opening.provisionalTitle ??
        proposeProvisionalTitle({ sheetText, requirements: cleaned });
      return NextResponse.json({
        ok: true,
        demo: true,
        stage2Url,
        styleMetrics: metrics,
        originalThesis: stance?.answerText ?? "",
        title,
        outlineSections,
        openingTurn: opening.openingMessage,
      });
    }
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
    .select("current_stage, title")
    .eq("id", paperId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!current) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const now = new Date().toISOString();
  const nextStage = Math.max((current.current_stage as number | null) ?? 1, 2);

  let pctx = await readPaperContext(supabase, paperId);
  let startingIdeas = "";
  let autoTitle: string | null = null;
  let autoOutline: { id: string; title: string; role: string }[] | undefined;
  let autoOpeningTurn: string | undefined;
  let cleanedReqs = requirements;
  let sheetText = body.rawText ?? "";
  let paperMetaPatch: Record<string, unknown> = {};

  if (body.autoStart) {
    if (!sheetText) {
      const { data: existingAsg } = await supabase
        .from("assignments")
        .select("raw_text")
        .eq("paper_id", paperId)
        .eq("user_id", user.id)
        .maybeSingle();
      sheetText = typeof existingAsg?.raw_text === "string" ? existingAsg.raw_text : "";
    }

    cleanedReqs = requirementsWithTrustedInstructor(requirements, sheetText);
    const outlineSections = buildInitialOutlineFromAssignment({
      requirements: cleanedReqs,
      rawText: sheetText,
    });
    const opening = await generateIntakeOpening({
      requirements: cleanedReqs,
      rawText: sheetText,
      outlineSections,
    });

    const existingPaperTitle =
      typeof current.title === "string" &&
      current.title.trim() &&
      !/^(?:untitled paper|new paper)$/i.test(current.title.trim())
        ? current.title.trim()
        : null;
    const candidateTitle =
      opening.provisionalTitle ??
      proposeProvisionalTitle({ sheetText, requirements: cleanedReqs });
    autoTitle = existingPaperTitle ?? candidateTitle ?? null;
    autoOutline = outlineSections;
    autoOpeningTurn = opening.openingMessage;

    const citationStyle =
      cleanedReqs.citationStyle.value === "other"
        ? cleanedReqs.citationStyleOther ?? "other"
        : cleanedReqs.citationStyle.value;
    const dueDate = coerceDueDate(cleanedReqs.dueDate.value);
    const requiredLength = formatLengthLabel(cleanedReqs.length.value);

    paperMetaPatch = {
      ...(autoTitle ? { title: autoTitle } : {}),
      ...(cleanedReqs.course.value ? { course: cleanedReqs.course.value } : {}),
      ...(dueDate ? { due_date: dueDate } : {}),
      ...(requiredLength ? { required_length: requiredLength } : {}),
      ...(citationStyle ? { citation_style: citationStyle } : {}),
    };

    await supabase.from("assignments").upsert(
      {
        paper_id: paperId,
        user_id: user.id,
        ...(sheetText ? { raw_text: sheetText } : {}),
        requirements: cleanedReqs,
        confirmed_at: now,
        field_confirmations: {},
      },
      { onConflict: "paper_id" },
    );

    const { document: existingDoc } = await loadSharedDocument(supabase, {
      paperId,
      userId: user.id,
    });
    const ops: SharedDocumentOp[] = [];
    if (autoTitle && !existingDoc.title) {
      ops.push({ type: "set_title", title: autoTitle });
    }
    if (existingDoc.sections.length === 0) {
      for (const sec of outlineSections) {
        ops.push({
          type: "add_section",
          id: sec.id,
          title: sec.title,
          role: sec.role,
          status: "open",
        });
      }
    }
    if (ops.length > 0) {
      await patchSharedDocument(supabase, {
        paperId,
        userId: user.id,
        baseVersion: existingDoc.version,
        actor: "pau",
        ops,
      });
    }

    pctx = await writePaperContext(supabase, paperId, user.id, (prev) => ({
      ...prev,
      northstar: true,
      readback: { ...opening.readback, confirmed: true },
      openingCoachingTurn: {
        text: opening.openingMessage,
        title: autoTitle,
        at: Date.now(),
      },
    }));

    const studentTurnText =
      body.sentText?.trim() ||
      (body.sentFiles?.length
        ? `Uploaded assignment: ${body.sentFiles.join(", ")}`
        : sheetText
          ? clipWords(sheetText, 400)
          : "");
    const turnsToRecord: { who: "student" | "pau"; text: string; channel: "typed" }[] = [];
    if (studentTurnText) {
      turnsToRecord.push({ who: "student", text: studentTurnText, channel: "typed" });
    }
    turnsToRecord.push({ who: "pau", text: opening.openingMessage, channel: "typed" });
    await appendConversationTurns(supabase, {
      paperId,
      userId: user.id,
      turns: turnsToRecord,
    });
  }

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
    const shapeSheet = sheetText;
    const shapeReqs = cleanedReqs;
    const runAutoShape = Boolean(body.autoStart);
    after(async () => {
      try {
        if (runAutoShape) {
          await kickShape(paperId, uid, shapeSheet, shapeReqs);
        }
        const input = await ghostInputFor(
          supabase,
          paperId,
          ghostCtx,
          shapeReqs,
        );
        await ensureGhostScript(supabase, paperId, uid, input, "stage1_complete");
      } catch (e) {
        console.warn("[ghost] after error", {
          name: (e as Error)?.name ?? "error",
        });
      }
    });
  }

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
      .update({
        current_stage: nextStage,
        ...paperMetaPatch,
        updated_at: now,
      })
      .eq("id", paperId)
      .eq("user_id", user.id),
  ]);

  return NextResponse.json({
    ok: true,
    stage2Url,
    styleMetrics: metrics,
    originalThesis: stance?.answerText ?? startingIdeas,
    ...(body.autoStart
      ? {
          title: autoTitle,
          outlineSections: autoOutline ?? [],
          openingTurn: autoOpeningTurn ?? "",
        }
      : {}),
  });
}
