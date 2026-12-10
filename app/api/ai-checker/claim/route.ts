import { NextResponse } from "next/server";
import { z } from "zod";
import { AI_CHECKER_MAX_RUBRIC_CHARS, validateAiCheckerDraft } from "@/lib/ai-checker/limits";
import { sanitizeAiCheckerClaimSnapshot } from "@/lib/ai-checker/sanitize-claim-snapshot";
import { requirementsFromAiCheckerRubric } from "@/lib/ai-checker/rubric-requirements";
import { ensureUserPaper } from "@/lib/papers/account";
import {
  buildAiCheckerClaimAutosaves,
  draftRedirectForClaim,
  paperTitleForClaim,
} from "@/lib/server/ai-checker/bootstrap-claim";
import { AI_CHECKER_CLAIM_MARKER_KEY, encodeAiCheckerClaimMarker } from "@/lib/ai-checker/claim-markers";
import { AI_CHECKER_CLAIM_STAGE_FLAG, paperEligibleForAiCheckerClaim } from "@/lib/server/ai-checker/claim-paper-guard";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

export const runtime = "nodejs";

const snapshotSchema = z
  .object({
    v: z.literal(1),
    at: z.number(),
    totalPercent: z.number(),
    reasoning: z.string(),
    basis: z.enum(["rubric", "student_goals"]),
    sections: z.array(z.record(z.string(), z.unknown())),
  })
  .passthrough();

const bodySchema = z.object({
  claimToken: z.string().uuid(),
  draftText: z.string(),
  rubricText: z.string().max(AI_CHECKER_MAX_RUBRIC_CHARS).default(""),
  snapshot: snapshotSchema,
  rubricGradeNotice: z.string().optional(),
});

export async function POST(request: Request) {
  if (!hasSupabaseConfig()) {
    return NextResponse.json({ error: "Claim is not available in this environment." }, { status: 503 });
  }

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid claim payload." }, { status: 400 });
  }

  if (body.rubricText.length > AI_CHECKER_MAX_RUBRIC_CHARS) {
    return NextResponse.json({ error: "Rubric is too long for the checker claim." }, { status: 400 });
  }

  const draftCheck = validateAiCheckerDraft(body.draftText);
  if (!draftCheck.ok) {
    return NextResponse.json({ error: "Draft no longer meets the checker limits." }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const paperId = body.claimToken;
  const eligible = await paperEligibleForAiCheckerClaim(supabase, user.id, paperId);
  if (!eligible.ok) {
    return NextResponse.json(
      { error: "This paper already exists and cannot be claimed from the checker." },
      { status: 409 },
    );
  }

  const ensured = await ensureUserPaper(supabase, user.id, paperId);
  if (!ensured.ok) {
    return NextResponse.json({ error: ensured.error }, { status: ensured.status });
  }

  const now = new Date().toISOString();
  const { error: markerError } = await supabase.from("paper_autosaves").upsert(
    {
      paper_id: ensured.id,
      user_id: user.id,
      field_key: AI_CHECKER_CLAIM_MARKER_KEY,
      draft_text: encodeAiCheckerClaimMarker(paperId),
      submitted: true,
      updated_at: now,
    },
    { onConflict: "paper_id,field_key" },
  );
  if (markerError) {
    return NextResponse.json({ error: "Could not reserve this checker claim." }, { status: 500 });
  }

  const { data: existingSession } = await supabase
    .from("paper_autosaves")
    .select("paper_id")
    .eq("paper_id", ensured.id)
    .eq("user_id", user.id)
    .eq("field_key", "loop_session")
    .maybeSingle();

  const snapshot = sanitizeAiCheckerClaimSnapshot(body.snapshot as PauGradeSnapshot);

  if (existingSession?.paper_id) {
    const { sections, drafts } = buildAiCheckerClaimAutosaves({
      draftText: body.draftText,
      snapshot,
    });
    const redirectUrl = draftRedirectForClaim(sections, drafts).replace("{paperId}", ensured.id);
    return NextResponse.json({ ok: true, paperId: ensured.id, redirectUrl, idempotent: true });
  }

  const requirements = await requirementsFromAiCheckerRubric(body.rubricText);
  const { autosaves, sections, drafts } = buildAiCheckerClaimAutosaves({
    draftText: body.draftText,
    snapshot,
  });

  const title = paperTitleForClaim(requirements, body.rubricText, body.draftText);
  const redirectTemplate = draftRedirectForClaim(sections, drafts);
  const redirectUrl = redirectTemplate.replace("{paperId}", ensured.id);

  const stageRows: Record<string, unknown>[] = [1, 2, 3, 4].map((stage) => ({
    paper_id: ensured.id,
    user_id: user.id,
    stage,
    status: "complete",
    completed_at: now,
    data: stage === 4 ? { [AI_CHECKER_CLAIM_STAGE_FLAG]: true } : {},
  }));
  stageRows.push({
    paper_id: ensured.id,
    user_id: user.id,
    stage: 5,
    status: "in_progress",
    data: {},
  });

  const { error: assignmentError } = await supabase.from("assignments").upsert(
    {
      paper_id: ensured.id,
      user_id: user.id,
      requirements,
      raw_text: body.rubricText.trim() || null,
      confirmed_at: now,
      field_confirmations: {},
    },
    { onConflict: "paper_id" },
  );
  if (assignmentError) {
    return NextResponse.json({ error: "Could not save the rubric for this paper." }, { status: 500 });
  }

  const firstSection = sections[0]?.key ?? null;
  const { error: paperError } = await supabase
    .from("papers")
    .update({
      title,
      assignment_prompt: requirements.promptQuestion.value || requirements.topic.value || null,
      current_stage: 5,
      resume: {
        stage: 5,
        sectionKey: firstSection,
        screen: "zoomed_in",
        at: Date.now(),
      },
      updated_at: now,
    })
    .eq("id", ensured.id)
    .eq("user_id", user.id);
  if (paperError) {
    return NextResponse.json({ error: "Could not start the paper." }, { status: 500 });
  }

  const { error: progressError } = await supabase.from("stage_progress").upsert(stageRows);
  if (progressError) {
    return NextResponse.json({ error: "Could not set paper progress." }, { status: 500 });
  }

  const autosaveRows = autosaves.map((row) => ({
    paper_id: ensured.id,
    user_id: user.id,
    field_key: row.field_key,
    draft_text: row.draft_text,
    submitted: row.submitted,
    updated_at: now,
  }));
  const { error: autosaveError } = await supabase.from("paper_autosaves").upsert(autosaveRows, {
    onConflict: "paper_id,field_key",
  });
  if (autosaveError) {
    return NextResponse.json({ error: "Could not load the draft into your paper." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, paperId: ensured.id, redirectUrl, idempotent: false });
}