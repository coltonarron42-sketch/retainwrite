import { NextResponse } from "next/server";
import { z } from "zod";
import { PAU_GRADE_SCREEN } from "@/lib/flow-checks/types";
import { buildPauGradeApiPayload } from "@/lib/pau-grade/api-response";
import { deliverableMatchesSnapshot } from "@/lib/pau-grade/deliverable-types";
import { clientPauGradeView, clientSafePauGradePayload } from "@/lib/pau-grade/client-view";
import { currentGradeHashesFromSaves, gradeSourceFromSkeleton, pauGradeContextFromAutosaves } from "@/lib/pau-grade/grade-paper-context";
import { hasSupabaseConfig } from "@/lib/env";
import { assignmentRequirementsSchema } from "@/lib/assignment/schema";
import { ensureUserPaper } from "@/lib/papers/account";
import { paperDraftsFromRows } from "@/lib/papers/draft-box";
import { portalSections } from "@/lib/papers/load";
import { storyAngleFromAssignment } from "@/lib/assignment/story-angle";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import { gradePaperHeuristic } from "@/lib/pau-grade/grade-heuristic";
import { enrichPauGradeSnapshot } from "@/lib/pau-grade/enrich-snapshot";
import { dedupeImprovementHintsForSections } from "@/lib/pau-grade/finalize-snapshot";
import { pauGradeShouldFullRegradeAfterAiCheckerClaim } from "@/lib/ai-checker/sanitize-claim-snapshot";
import { mergeIncrementalPauGrade } from "@/lib/pau-grade/incremental-grade";
import { PAU_GRADE_UNCHANGED_MESSAGE } from "@/lib/pau-grade/regrade-messages";
import {
  backfillSnapshotSectionTexts,
  snapshotWithSectionFingerprints,
} from "@/lib/pau-grade/section-texts";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { changedSectionKeys, sectionTextHashes } from "@/lib/papers/section-text-hash";
import { runCitationAudit } from "@/lib/pau-grade/citation-audit";
import { loadPaperPortal } from "@/lib/papers/load";
import { citationAuditCorpusForGrade } from "@/lib/server/pau-grade/citation-audit-source";
import { generatePauGradeDeliverable } from "@/lib/server/pau-grade/generate-deliverable";
import { readPauGradeDeliverable } from "@/lib/server/pau-grade/deliverable-store";
import { appendPauGradeSnapshot, readPauGradeHistory } from "@/lib/server/pau-grade/store";
import { runPauGrade } from "@/lib/server/pau-grade/run-grade";
import { createClient } from "@/lib/supabase/server";
import { loadSharedDocument } from "@/lib/server/papers/shared-document-store";

export const runtime = "nodejs";
/** Grade plus the hand-graded PDF must finish in this invocation, not after the response is cut off. */
export const maxDuration = 120;

type Ctx = { params: Promise<{ paperId: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  if (!z.string().uuid().safeParse(paperId).success) {
    return NextResponse.json({ error: "Invalid paper id" }, { status: 400 });
  }
  if (!hasSupabaseConfig()) return NextResponse.json({ error: "Unavailable" }, { status: 503 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const ensured = await ensureUserPaper(supabase, user.id, paperId);
  if (!ensured.ok) return NextResponse.json({ error: ensured.error }, { status: ensured.status });

  const [{ data: saves }, history, deliverable] = await Promise.all([
    supabase
      .from("paper_autosaves")
      .select("field_key, draft_text")
      .eq("paper_id", paperId)
      .eq("user_id", user.id),
    readPauGradeHistory(paperId, user.id),
    readPauGradeDeliverable(paperId, user.id),
  ]);
  const view = clientPauGradeView(history);
  if (!view.ok) return NextResponse.json({ ok: false, phase: "empty" });
  const skeletonDoc = await loadSharedDocument(supabase, { paperId, userId: user.id })
    .then((r) => r.document)
    .catch(() => null);
  const currentHashes = currentGradeHashesFromSaves(
    (saves ?? []).map((row) => ({ field_key: String(row.field_key ?? ""), draft_text: row.draft_text ?? null })),
    skeletonDoc,
  );
  const payload = buildPauGradeApiPayload({
    snapshot: view.snapshot,
    historyCount: view.historyCount,
    currentHashes,
    deliverable,
  });
  return NextResponse.json(clientSafePauGradePayload(payload));
}

const postBodySchema = z.object({
  force: z.boolean().optional(),
});

export async function POST(request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  let force = false;
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      const raw = await request.json();
      const parsedBody = postBodySchema.safeParse(raw);
      if (parsedBody.success) force = parsedBody.data.force === true;
    } catch {
      force = false;
    }
  }
  if (!z.string().uuid().safeParse(paperId).success) {
    return NextResponse.json({ error: "Invalid paper id" }, { status: 400 });
  }
  if (!hasSupabaseConfig()) return NextResponse.json({ error: "Unavailable" }, { status: 503 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const ensured = await ensureUserPaper(supabase, user.id, paperId);
  if (!ensured.ok) return NextResponse.json({ error: ensured.error }, { status: ensured.status });

  const [{ data: saves }, { data: assignment }, { data: paperRow }] = await Promise.all([
    supabase
      .from("paper_autosaves")
      .select("field_key, draft_text")
      .eq("paper_id", paperId)
      .eq("user_id", user.id),
    supabase.from("assignments").select("requirements, story_angle").eq("paper_id", paperId).eq("user_id", user.id).maybeSingle(),
    supabase.from("papers").select("current_stage").eq("id", paperId).eq("user_id", user.id).maybeSingle(),
  ]);

  let session: unknown = null;
  const sessionRow = (saves ?? []).find((row) => row.field_key === "loop_session");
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
    }));
  const intro = parsed.sections.find((s) => s.kind === "intro");
  const thesis = (intro?.ideas ?? []).map((idea) => idea.trim()).find(Boolean) ?? "";
  const legacyDrafts = paperDraftsFromRows(saves ?? []);
  // #496: grade the Skeleton the student sees, the same loaded document the chat and welcome back read.
  const skeletonDoc = await loadSharedDocument(supabase, { paperId, userId: user.id })
    .then((r) => r.document)
    .catch(() => null);
  const graded = gradeSourceFromSkeleton(
    (saves ?? []).map((row) => ({ field_key: String(row.field_key ?? ""), draft_text: row.draft_text ?? null })),
    { sections, drafts: legacyDrafts, thesis },
    skeletonDoc,
  );
  const drafts = graded.drafts;
  const sectionSentences = graded.sectionSentences;
  const gradedSections = graded.sections;
  const gradedThesis = graded.thesis;
  const requirementsParsed = assignment?.requirements
    ? assignmentRequirementsSchema.safeParse(assignment.requirements)
    : null;
  const requirements = requirementsParsed?.success ? requirementsParsed.data : null;

  const storyAngle = storyAngleFromAssignment(assignment?.story_angle);
  const gradeInput = {
    sections: gradedSections,
    drafts,
    sectionSentences,
    requirements,
    thesis: gradedThesis,
    storyAngle,
  };

  const sentences = flattenPaperSentences({
    sections: gradedSections.map((s) => ({ ...s, ideas: [] })),
    drafts,
    sectionSentences,
  });
  const currentHashes = sectionTextHashes(gradedSections, drafts);
  const priorHistory = await readPauGradeHistory(paperId, user.id);
  const latestSnapshot = priorHistory.snapshots.at(-1) ?? null;

  const dedupeMeta = {
    sectionMeta: gradedSections,
    thesis: gradedThesis,
    sentences,
  };

  const attachFingerprints = (raw: PauGradeSnapshot) => snapshotWithSectionFingerprints(raw, gradedSections, drafts);

  const dedupe = (raw: PauGradeSnapshot, keysToRefresh: string[]) =>
    attachFingerprints(
      keysToRefresh.length
        ? dedupeImprovementHintsForSections({
            snapshot: raw,
            sectionKeysToRefresh: keysToRefresh,
            ...dedupeMeta,
          })
        : raw,
    );

  const scoreFull = async () => {
    try {
      return await runPauGrade(gradeInput);
    } catch {
      return gradePaperHeuristic({ ...gradeInput, sentences });
    }
  };

  let snapshot: PauGradeSnapshot;
  let appendSnapshot = true;

  if (!latestSnapshot?.sectionHashes) {
    try {
      const keys = gradedSections.map((s) => s.key);
      snapshot = dedupe(await scoreFull(), keys);
    } catch {
      return NextResponse.json({ error: "Grading failed. Try again in a moment." }, { status: 500 });
    }
  } else {
    const changed = changedSectionKeys(latestSnapshot.sectionHashes, currentHashes);
    if (changed.length > 0 && pauGradeShouldFullRegradeAfterAiCheckerClaim(latestSnapshot)) {
      try {
        const keys = gradedSections.map((s) => s.key);
        snapshot = dedupe(await scoreFull(), keys);
      } catch {
        return NextResponse.json({ error: "Grading failed. Try again in a moment." }, { status: 500 });
      }
    } else if (changed.length > 0) {
      try {
        const partial = await runPauGrade(gradeInput, {
          sectionKeysToScore: changed,
          priorSnapshot: latestSnapshot,
        });
        snapshot = dedupe(
          mergeIncrementalPauGrade({
            prior: latestSnapshot,
            scoredSections: partial.sections,
            changedSectionKeys: changed,
            currentHashes,
            sectionMeta: gradedSections,
            drafts,
            sectionSentences,
            modelReasoning: partial.reasoning,
            requirements,
          }),
          changed,
        );
      } catch {
        try {
          const partial = gradePaperHeuristic({ ...gradeInput, sentences });
          snapshot = dedupe(
            mergeIncrementalPauGrade({
              prior: latestSnapshot,
              scoredSections: partial.sections.filter((row) => changed.includes(row.sectionKey)),
              changedSectionKeys: changed,
              currentHashes,
              sectionMeta: gradedSections,
              drafts,
              sectionSentences,
              modelReasoning: partial.reasoning,
              requirements,
            }),
            changed,
          );
        } catch {
          return NextResponse.json({ error: "Grading failed. Try again in a moment." }, { status: 500 });
        }
      }
    } else if (!force && pauGradeShouldFullRegradeAfterAiCheckerClaim(latestSnapshot)) {
      try {
        const keys = gradedSections.map((s) => s.key);
        snapshot = dedupe(await scoreFull(), keys);
      } catch {
        return NextResponse.json({ error: "Grading failed. Try again in a moment." }, { status: 500 });
      }
    } else if (!force) {
      appendSnapshot = false;
      snapshot = enrichPauGradeSnapshot({
        snapshot: backfillSnapshotSectionTexts(latestSnapshot, gradedSections, drafts),
        requirements,
        sections: gradedSections,
        drafts,
        sectionSentences,
      });
    } else {
      try {
        const keys = gradedSections.map((s) => s.key);
        snapshot = dedupe(await scoreFull(), keys);
      } catch {
        return NextResponse.json({ error: "Grading failed. Try again in a moment." }, { status: 500 });
      }
    }
  }

  snapshot = enrichPauGradeSnapshot({
    snapshot,
    requirements,
    sections: gradedSections,
    drafts,
    sectionSentences,
  });

  const portal = await loadPaperPortal(user.id, paperId);
  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name")
    .eq("user_id", user.id)
    .maybeSingle();
  const studentName = typeof profile?.display_name === "string" ? profile.display_name : null;

  const renderDeliverable = (snap: PauGradeSnapshot) => {
    if (!portal) return Promise.resolve(null);
    return generatePauGradeDeliverable({
      paperId,
      userId: user.id,
      snapshot: snap,
      portal,
      studentName,
    });
  };

  if (!appendSnapshot) {
    let priorDeliverable = await readPauGradeDeliverable(paperId, user.id);
    if (!deliverableMatchesSnapshot(priorDeliverable, snapshot.at)) {
      priorDeliverable = await renderDeliverable(snapshot);
    }
    const apiPayload = buildPauGradeApiPayload({
      snapshot,
      historyCount: priorHistory.snapshots.length,
      currentHashes,
      deliverable: priorDeliverable,
    });
    return NextResponse.json(
      clientSafePauGradePayload({
        ...apiPayload,
        unchanged: true,
        unchangedMessage: PAU_GRADE_UNCHANGED_MESSAGE,
      }),
    );
  }

  if (portal) {
    const corpus = await citationAuditCorpusForGrade({ portal, studentName });
    snapshot = { ...snapshot, citationAudit: runCitationAudit(corpus) };
  }

  const history = await appendPauGradeSnapshot(paperId, user.id, snapshot);
  const deliverable = await renderDeliverable(snapshot);
  const stage = (paperRow?.current_stage as number | null) ?? 5;
  await supabase
    .from("papers")
    .update({
      resume: { stage, screen: PAU_GRADE_SCREEN },
      updated_at: new Date().toISOString(),
    })
    .eq("id", paperId)
    .eq("user_id", user.id);

  const latest = clientPauGradeView(history);
  const snap = latest.ok ? latest.snapshot : snapshot;
  const apiPayload = buildPauGradeApiPayload({
    snapshot: snap,
    historyCount: history.snapshots.length,
    currentHashes,
    deliverable,
  });
  return NextResponse.json(clientSafePauGradePayload(apiPayload));
}