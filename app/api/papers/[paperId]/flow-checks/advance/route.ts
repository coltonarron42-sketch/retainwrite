import { NextResponse } from "next/server";
import { z } from "zod";
import { replaceSectionSentence } from "@/lib/flow-checks/fix";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import {
  allFlagsResolved,
  completeFinalPass,
  confirmFormatting,
  flowFlagsForSession,
  markFlag,
  nextUnresolvedFlag,
  parseFlowProgress,
} from "@/lib/flow-checks/progress";
import { buildFlowSessionView } from "@/lib/flow-checks/session-view";
import { FLOW_CHECKS_PROGRESS_KEY } from "@/lib/flow-checks/types";
import { FLOW_CHECKS_SCREEN, studentDraftText } from "@/lib/drafting/write-order";
import { hasSupabaseConfig } from "@/lib/env";
import { ensureUserPaper } from "@/lib/papers/account";
import { hashSectionSavedText } from "@/lib/papers/section-text-hash";
import { sectionContentKey } from "@/lib/papers/draft-box";
import { sectionSentencesKey } from "@/lib/papers/sentence-records";
import { sentenceAutosaveRow, sentenceStoreAfterSectionProseUpdate } from "@/lib/papers/section-sentence-save";
import { validateSectionDraftAutosave } from "@/lib/papers/coaching-draft-save-block";
import { loadCoachingPasteBlocklist } from "@/lib/papers/load-coaching-paste-blocklist";
import { loadPaperPortal } from "@/lib/papers/load";
import { formattingChoicesReplay } from "@/lib/flow-checks/formatting";
import { sourceTextCacheKey } from "@/lib/flow-checks/source-text";
import { buildFormattingForPortal } from "@/lib/server/flow-checks/run-formatting";
import { readFlowAnalysis, readFlowFormatting, writeFlowAnalysis, writeFlowFormatting } from "@/lib/server/flow-checks/store";
import { flowPaperContextFromSaves } from "@/lib/server/flow-checks/paper-context";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const bodySchema = z.object({
  action: z.enum(["fix", "skip", "final_pass_done", "formatting_confirm"]),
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

  const sessionRow = (saves ?? []).find((row) => row.field_key === "loop_session");
  let session: unknown = null;
  try {
    session = sessionRow?.draft_text ? JSON.parse(sessionRow.draft_text) : null;
  } catch {
    session = null;
  }
  const paperCtx = flowPaperContextFromSaves(session, saves ?? []);
  const { sections, sentences } = paperCtx;
  const drafts = { ...paperCtx.drafts };

  let analysis = await readFlowAnalysis(paperId, user.id);
  if (!analysis) {
    return NextResponse.json(
      { error: "Flow checks are still loading. Wait a moment and try again." },
      { status: 409 },
    );
  }

  const progressRow = (saves ?? []).find((row) => row.field_key === FLOW_CHECKS_PROGRESS_KEY);
  let progress = parseFlowProgress(progressRow?.draft_text);

  if (body.action === "formatting_confirm") {
    const portal = await loadPaperPortal(user.id, paperId);
    if (!portal) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const { data: profile } = await supabase
      .from("profiles")
      .select("display_name")
      .eq("user_id", user.id)
      .maybeSingle();
    const studentName = typeof profile?.display_name === "string" ? profile.display_name : null;
    const prior = await readFlowFormatting(paperId, user.id);
    const replay = formattingChoicesReplay(prior);
    const { formatting, sourceTextCache } = await buildFormattingForPortal(portal, studentName, {
      saves: saves ?? [],
      paperId,
      userId: user.id,
      citationOverrides: replay.citationOverrides,
      headingDetailPatches: replay.headingDetailPatches,
    });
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
    progress = confirmFormatting(completeFinalPass(progress));
  } else if (body.action === "final_pass_done") {
    progress = completeFinalPass(progress);
  } else {
    const sessionFlags = flowFlagsForSession(analysis.flags, sentences);
    const flag =
      (body.flagId && sessionFlags.find((row) => row.id === body.flagId)) ||
      nextUnresolvedFlag(sessionFlags, progress);
    if (!flag) {
      if (allFlagsResolved(sessionFlags, progress) && !progress.finalPassDone) {
        progress = completeFinalPass(progress);
      }
      const formatting = progress.formattingConfirmed ? await readFlowFormatting(paperId, user.id) : null;
      return NextResponse.json(
        buildFlowSessionView({
          analysis,
          progress,
          sentences,
          mode: "work",
          formatting,
          paperId,
        }),
      );
    }
    if (body.action === "fix") {
      const replacement = body.text?.trim();
      if (!replacement) return NextResponse.json({ error: "Missing text" }, { status: 400 });
      const fieldKey = sectionContentKey(flag.sectionKey);
      const coachingBlocklist = await loadCoachingPasteBlocklist(paperId, user.id);
      const replacementGuard = validateSectionDraftAutosave({
        fieldKey,
        text: replacement,
        blocklist: coachingBlocklist,
      });
      if (!replacementGuard.ok) {
        return NextResponse.json({ error: replacementGuard.error }, { status: 400 });
      }
      const sectionText = studentDraftText(drafts, flag.sectionKey);
      const updated = replaceSectionSentence(sectionText, flag.sentenceIndex, replacement);
      const updatedGuard = validateSectionDraftAutosave({
        fieldKey,
        text: updated,
        blocklist: coachingBlocklist,
      });
      if (!updatedGuard.ok) {
        return NextResponse.json({ error: updatedGuard.error }, { status: 400 });
      }
      const nowFix = new Date().toISOString();
      await supabase.from("paper_autosaves").upsert(
        {
          paper_id: paperId,
          user_id: user.id,
          field_key: fieldKey,
          draft_text: updated,
          submitted: true,
          updated_at: nowFix,
        },
        { onConflict: "paper_id,field_key" },
      );
      const sentencesKey = sectionSentencesKey(flag.sectionKey);
      const sentenceRow = (saves ?? []).find((row) => row.field_key === sentencesKey);
      const sentenceStore = sentenceStoreAfterSectionProseUpdate({
        existingStoreRaw: sentenceRow?.draft_text ?? null,
        updatedPlainText: updated,
      });
      const sentenceWrite = sentenceAutosaveRow(flag.sectionKey, sentenceStore);
      await supabase.from("paper_autosaves").upsert(
        {
          paper_id: paperId,
          user_id: user.id,
          field_key: sentenceWrite.fieldKey,
          draft_text: sentenceWrite.draftText,
          submitted: true,
          updated_at: nowFix,
        },
        { onConflict: "paper_id,field_key" },
      );
      drafts[flag.sectionKey] = updated;
      analysis = {
        ...analysis,
        sectionHashes: {
          ...(analysis.sectionHashes ?? {}),
          [flag.sectionKey]: hashSectionSavedText(updated),
        },
      };
    }
    progress = markFlag(progress, flag.id, body.action === "fix" ? "fixed" : "skipped");
    if (allFlagsResolved(sessionFlags, progress) && !progress.finalPassDone) {
      progress = completeFinalPass(progress);
    }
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
  if (body.action === "fix") {
    await writeFlowAnalysis(paperId, user.id, analysis);
  }
  await supabase
    .from("papers")
    .update({
      resume: { stage: paperStage, screen: FLOW_CHECKS_SCREEN },
      updated_at: now,
    })
    .eq("id", paperId)
    .eq("user_id", user.id);

  const refreshedSentences = flattenPaperSentences({ sections, drafts: { ...drafts } });
  const formatting = progress.formattingConfirmed ? await readFlowFormatting(paperId, user.id) : null;
  return NextResponse.json(
    buildFlowSessionView({
      analysis,
      progress,
      sentences: refreshedSentences,
      mode: "work",
      formatting,
      paperId,
    }),
  );
}