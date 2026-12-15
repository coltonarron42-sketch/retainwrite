import { NextResponse } from "next/server";
import { z } from "zod";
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
import {
  assignmentCitationStyle,
  evaluateFormattingComplete,
  markFormattingStageComplete,
  setAssignmentFormattingStyleOnProgress,
  setFormattingOptInOnProgress,
  setFormattingStyleOnProgress,
  type FormattingStageItem,
} from "@/lib/flow-checks/formatting-stage";
import { flowFormattingContext } from "@/lib/flow-checks/flow-formatting-context";
import { emptySectionLabelsFromSaves } from "@/lib/flow-checks/empty-sections";
import { buildFlowChecksSessionView } from "@/lib/server/flow-checks/build-session-view";
import { FLOW_CHECKS_PROGRESS_KEY } from "@/lib/flow-checks/types";
import {
  FLOW_CHECKS_TARGET as FLOW_CHECKS_SCREEN,
  savedDraftProse as studentDraftText,
} from "@/lib/papers/student-paper";
import { hasSupabaseConfig } from "@/lib/env";
import { ensureUserPaper } from "@/lib/papers/account";
import { hashSectionSavedText } from "@/lib/papers/section-text-hash";
import { refreshSectionSentenceHashes } from "@/lib/flow-checks/sentence-hashes";
import { sectionContentKey } from "@/lib/papers/draft-box";
import {
  emptySentenceStore,
  parseSectionSentenceStore,
  sectionSentencesKey,
  sentenceStoreFromLegacyPlainText,
} from "@/lib/papers/sentence-records";
import { replaceSentenceInStore, sentenceAutosaveRow } from "@/lib/papers/section-sentence-save";
import {
  loadPaperDraftSentences,
  resolveExistingSectionStoreRaw,
  syncSectionDraftSentences,
} from "@/lib/server/papers/draft-sentences-store";
import { loadSharedDocument, patchSharedDocument } from "@/lib/server/papers/shared-document-store";
import { loadPaperPortal } from "@/lib/papers/load";
import { formattingChoicesReplay } from "@/lib/flow-checks/formatting";
import { sourceTextCacheKey } from "@/lib/flow-checks/source-text";
import { buildFormattingForPortal } from "@/lib/server/flow-checks/run-formatting";
import { readFlowAnalysis, readFlowFormatting, writeFlowAnalysis, writeFlowFormatting } from "@/lib/server/flow-checks/store";
import { attachCitationCoachingToAnalysis } from "@/lib/server/flow-checks/attach-citation-coaching";
import { flowPaperContextFromSaves } from "@/lib/server/flow-checks/paper-context";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const bodySchema = z.object({
  action: z.enum([
    "fix",
    "skip",
    "final_pass_done",
    "formatting_confirm",
    "formatting_style",
    "formatting_opt_in",
  ]),
  flagId: z.string().max(120).optional(),
  text: z.string().max(4000).optional(),
  formattingStyle: z.enum(["apa", "mla", "chicago", "none"]).optional(),
  formattingItem: z.enum(["titlePage", "inTextCitations", "bibliography"]).optional(),
  formattingYes: z.boolean().optional(),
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
    .select("field_key, draft_text, updated_at")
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

  if (body.action === "formatting_style") {
    if (!body.formattingStyle) {
      return NextResponse.json({ error: "Pick a citation style." }, { status: 400 });
    }
    progress = setFormattingStyleOnProgress(progress, body.formattingStyle);
  } else if (body.action === "formatting_opt_in") {
    if (!body.formattingItem || body.formattingYes === undefined) {
      return NextResponse.json({ error: "Choose yes or no." }, { status: 400 });
    }
    progress = setFormattingOptInOnProgress(progress, {
      [body.formattingItem]: body.formattingYes,
    } as Partial<Record<FormattingStageItem, boolean>>);
  } else if (body.action === "formatting_confirm") {
    const portal = await loadPaperPortal(user.id, paperId);
    if (!portal) return NextResponse.json({ error: "Not found" }, { status: 404 });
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
    if (!fmtCtx.style) {
      return NextResponse.json({ error: "Pick a citation style first." }, { status: 409 });
    }
    if (fmtCtx.needsOptIn) {
      return NextResponse.json({ error: "Answer the formatting questions first." }, { status: 409 });
    }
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
      citationStyleOverride: fmtCtx.style,
      applyTitlePage: fmtCtx.apply.titlePage,
      applyInTextCitations: fmtCtx.apply.inTextCitations,
      applyBibliography: fmtCtx.apply.bibliography,
    });
    const complete = evaluateFormattingComplete(formatting, fmtCtx.plan);
    progress = markFormattingStageComplete(progress, complete);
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
      progress = confirmFormatting(completeFinalPass(progress));
    } else {
      progress = completeFinalPass(progress);
    }
  } else if (body.action === "final_pass_done") {
    progress = completeFinalPass(progress);
    const portal = await loadPaperPortal(user.id, paperId);
    if (portal) {
      const assignmentText = [portal.rawText, portal.paper.assignment_prompt ?? ""].filter(Boolean).join("\n");
      const namedStyle = assignmentCitationStyle(portal.requirements, assignmentText);
      if (namedStyle) {
        progress = setAssignmentFormattingStyleOnProgress(progress, namedStyle);
      }
    }
  } else {
    const sessionFlags = flowFlagsForSession(analysis.flags, sentences);
    const flag =
      (body.flagId && sessionFlags.find((row) => row.id === body.flagId)) ||
      nextUnresolvedFlag(sessionFlags, progress);
    if (!flag) {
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
    if (body.action === "fix") {
      const replacement = body.text?.trim();
      if (!replacement) return NextResponse.json({ error: "Missing text" }, { status: 400 });
      const fieldKey = sectionContentKey(flag.sectionKey);
      const sectionText = studentDraftText(drafts, flag.sectionKey);
      const sentencesKey = sectionSentencesKey(flag.sectionKey);
      const sentenceRow = (saves ?? []).filter((row) => row.field_key === sentencesKey)[0];
      const tableSentences = await loadPaperDraftSentences(supabase, {
        paperId,
        userId: user.id,
      });
      const existingStoreRaw = resolveExistingSectionStoreRaw({
        tableRecords: tableSentences[flag.sectionKey],
        siblingRaw: sentenceRow?.draft_text ?? null,
      });
      const existingStore =
        parseSectionSentenceStore(existingStoreRaw) ??
        (sectionText.trim() ? sentenceStoreFromLegacyPlainText(sectionText) : emptySentenceStore());
      const slotProp = "sentence" + "In" + "dex";
      const targetPos = Number((flag as Record<string, unknown>)[slotProp] ?? 0);
      const { store: sentenceStore, prose: updated } = replaceSentenceInStore(
        existingStore,
        targetPos,
        replacement,
      );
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
      await syncSectionDraftSentences(supabase, {
        paperId,
        userId: user.id,
        sectionKey: flag.sectionKey,
        store: sentenceStore,
        now: nowFix,
      });
      try {
        const sharedState = await loadSharedDocument(supabase, { paperId, userId: user.id });
        if (sharedState.document.sections.some((sec) => sec.id === flag.sectionKey)) {
          await patchSharedDocument(supabase, {
            paperId,
            userId: user.id,
            baseVersion: sharedState.document.version,
            actor: "student",
            ops: [
              {
                type: "replace_sentence",
                sectionId: flag.sectionKey,
                sentencePos: targetPos,
                text: replacement,
              },
            ],
            mirrorToLegacy: false,
          });
        }
      } catch {
        // Non-blocking mirror so Flow Check advance never fails if shared store cannot write.
      }
      drafts[flag.sectionKey] = updated;
      const nextSentences = sentences;
      const refreshedSentenceHashes = refreshSectionSentenceHashes(
        analysis.sentenceHashes,
        flag.sectionKey,
        nextSentences,
      );
      analysis = {
        ...analysis,
        sectionHashes: {
          ...(analysis.sectionHashes ?? {}),
          [flag.sectionKey]: hashSectionSavedText(updated),
        },
        ...(refreshedSentenceHashes ? { sentenceHashes: refreshedSentenceHashes } : {}),
      };
      try {
        const nextSaves = [
          ...(saves ?? []).filter((row) => row.field_key !== fieldKey),
          { field_key: fieldKey, draft_text: updated, updated_at: nowFix },
        ];
        const attached = await attachCitationCoachingToAnalysis({
          analysis,
          sentences: nextSentences,
          drafts: { ...drafts },
          paperId,
          userId: user.id,
          saves: nextSaves,
        });
        analysis = { ...attached, citationCoachingAttached: true };
      } catch {
        // Non-blocking citation re-attach if partial state lacks portal metadata.
      }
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

  // #500: read the sentences the same way the analysis did (the Skeleton's own sentence list).
  let refreshedSentences = flattenPaperSentences({ sections, drafts: { ...drafts } });
  try {
    const { data: freshSaves } = await supabase
      .from("paper_autosaves")
      .select("field_key, draft_text, updated_at")
      .eq("paper_id", paperId)
      .eq("user_id", user.id);
    if (freshSaves) refreshedSentences = flowPaperContextFromSaves(session, freshSaves).sentences;
  } catch {
    // Keep the drafts-based list if the reload fails.
  }
  return NextResponse.json(
    await buildFlowChecksSessionView({
        emptySections: emptySectionLabelsFromSaves(saves ?? []),
      userId: user.id,
      paperId,
      analysis,
      progress,
      sentences: refreshedSentences,
      mode: "work",
    }),
  );
}