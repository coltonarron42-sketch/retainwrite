/**
 * Colton, Dec 14, 2026: with no Stage 1 empty state, a new paper's assignment arrives in the one continuous chat.
 * While the paper has no assignment text and no Skeleton sections yet, the student's message is read as their
 * assignment the same way the old intake read it (typed description allowed). When it states an assignment, it is
 * saved, the Skeleton sections are built from it, a provisional title is set, the paper moves on from stage 1, and
 * the hidden ghost is built in the background. Otherwise nothing changes and Pau simply answers.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { DESCRIBED_MIN_WORDS, parseAssignmentCorpus } from "@/lib/assignment/parse";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { requirementsWithTrustedInstructor } from "@/lib/assignment/instructor";
import { proposeProvisionalTitle } from "@/lib/assignment/paper-title";
import { formatLengthLabel } from "@/lib/assignment/pages-to-words";
import { coerceDueDate } from "@/lib/papers/funding";
import type { SharedDocumentOp, SharedPaperDocument } from "@/lib/papers/shared-document";
import { buildInitialOutlineFromAssignment } from "@/lib/skeleton/intake-outline";
import { loadSharedDocument, patchSharedDocument } from "@/lib/server/papers/shared-document-store";

export async function captureAssignmentFromChat(
  supabase: SupabaseClient,
  input: {
    paperId: string;
    userId: string;
    message: string;
    doc: SharedPaperDocument | null;
    assignmentRawText: string | null | undefined;
    later: (task: () => Promise<void>) => void;
  },
): Promise<{ document: SharedPaperDocument; title: string | null; requirements: AssignmentRequirements } | null> {
  const { paperId, userId, message } = input;
  if (input.assignmentRawText?.trim()) return null;
  if ((input.doc?.sections.length ?? 0) > 0) return null;
  const text = message.trim();
  if (!text) return null;

  const parsed = await parseAssignmentCorpus(text, { mode: "live", minWords: DESCRIBED_MIN_WORDS, described: true });
  if (parsed.needsInput || parsed.needsConfirmation) return null;
  const requirements = requirementsWithTrustedInstructor(parsed.requirements, parsed.rawText);
  const outline = buildInitialOutlineFromAssignment({ requirements, rawText: parsed.rawText });
  if (!outline.length) return null;

  const { data: paper } = await supabase
    .from("papers")
    .select("current_stage, title")
    .eq("id", paperId)
    .eq("user_id", userId)
    .maybeSingle();
  const existingTitle =
    typeof paper?.title === "string" && paper.title.trim() && !/^(?:untitled paper|new paper)$/i.test(paper.title.trim())
      ? paper.title.trim()
      : null;
  const title = existingTitle ?? proposeProvisionalTitle({ sheetText: parsed.rawText, requirements }) ?? null;

  await supabase.from("assignments").upsert(
    {
      paper_id: paperId,
      user_id: userId,
      raw_text: parsed.rawText,
      requirements,
      parse_meta: parsed.parseMeta,
      parse_status: "ready",
      confirmed_at: new Date().toISOString(),
    },
    { onConflict: "paper_id" },
  );

  const { document: existingDoc } = await loadSharedDocument(supabase, { paperId, userId });
  const ops: SharedDocumentOp[] = [];
  if (title && !existingDoc.title) ops.push({ type: "set_title", title });
  if (existingDoc.sections.length === 0) {
    for (const sec of outline) {
      ops.push({ type: "add_section", id: sec.id, title: sec.title, role: sec.role, status: "open" });
    }
  }
  let document = existingDoc;
  if (ops.length) {
    const patched = await patchSharedDocument(supabase, {
      paperId,
      userId,
      baseVersion: existingDoc.version,
      actor: "pau",
      ops,
    });
    if (patched.ok) document = patched.document;
  }

  const citationStyle =
    requirements.citationStyle.value === "other"
      ? requirements.citationStyleOther ?? "other"
      : requirements.citationStyle.value;
  const dueDate = coerceDueDate(requirements.dueDate.value);
  const requiredLength = formatLengthLabel(requirements.length.value);
  await supabase
    .from("papers")
    .update({
      current_stage: Math.max((paper?.current_stage as number | null) ?? 1, 2),
      ...(title && !existingTitle ? { title } : {}),
      ...(requirements.course.value ? { course: requirements.course.value } : {}),
      ...(dueDate ? { due_date: dueDate } : {}),
      ...(requiredLength ? { required_length: requiredLength } : {}),
      ...(citationStyle ? { citation_style: citationStyle } : {}),
    })
    .eq("id", paperId)
    .eq("user_id", userId);

  // The hidden ghost is internal only; it is built in the background like it was after intake.
  input.later(async () => {
    const { ensureGhostScript, ghostInputFor } = await import("@/lib/server/ghost/store");
    const { readPaperContext } = await import("@/lib/server/paper-context/store");
    try {
      const pctx = await readPaperContext(supabase, paperId);
      await ensureGhostScript(supabase, paperId, userId, await ghostInputFor(supabase, paperId, pctx, requirements), "stage1_complete");
    } catch (e) {
      console.warn("[ghost] chat assignment error", { name: (e as Error)?.name ?? "error" });
    }
  });

  return { document, title, requirements };
}
