import type { SupabaseClient } from "@supabase/supabase-js";
import {
  applyCorrectionsToRequirements,
  buildPaperMetaPatchFromCorrections,
  type ExtractedCorrections,
} from "@/lib/assignment/chat-correction";
import {
  planContinuousDocumentOps,
  type ContinuousTurnPayload,
} from "@/lib/coach/continuous-turn";
import type { SharedDocumentOp, SharedPaperDocument } from "@/lib/papers/shared-document";
import { writePaperContext } from "@/lib/server/paper-context/store";

export type ContinuousApplyResult = {
  docUpdated: boolean;
  updatedTitle: string | null;
  correctedFields: string[];
  document: SharedPaperDocument;
};

function targetForOp(op: SharedDocumentOp): string {
  switch (op.type) {
    case "set_title":
      return "title";
    case "add_section":
    case "delete_section":
    case "reorder_sections":
      return "sections";
    case "rename_section":
    case "set_section_prose":
    case "replace_sentence":
    case "insert_sentence":
    case "delete_sentence":
    case "set_section_notes":
      return `section:${op.sectionId}`;
    case "restore_revision":
      return "document";
  }
}

function overlapsConflict(opTarget: string, conflictTargets: readonly string[]): boolean {
  for (const conflict of conflictTargets) {
    if (conflict === opTarget) return true;
    if (conflict === "document" || opTarget === "document") return true;
    if (
      (conflict === "sections" && opTarget.startsWith("section:")) ||
      (opTarget === "sections" && conflict.startsWith("section:"))
    ) {
      return true;
    }
  }
  return false;
}

function mergeReadbackMustInclude(existing: readonly string[], corrections: ExtractedCorrections): string[] {
  const next = existing.slice();
  const replaceOrPush = (pattern: RegExp, replacement: string) => {
    for (let pos = 0; pos < next.length; pos += 1) {
      if (pattern.test(next[pos]!)) {
        next[pos] = replacement;
        return;
      }
    }
    next.push(replacement);
  };

  if (corrections.patch.requiredLength) {
    replaceOrPush(/\b\d[\d,\s–-]*\s*(?:words?|pages?)\b/i, corrections.patch.requiredLength);
  }
  if (corrections.patch.citationStyle) {
    const label =
      corrections.patch.citationStyle === "other" && corrections.patch.citationStyleOther
        ? corrections.patch.citationStyleOther
        : corrections.patch.citationStyle;
    replaceOrPush(/\b(?:apa|mla|chicago|harvard|ieee|ama|turabian)\b/i, label);
  }
  if (corrections.patch.dueDate) {
    replaceOrPush(/\bdue\b/i, `Due ${corrections.coercedDueDate ?? corrections.patch.dueDate}`);
  }
  return next;
}

async function applyB3CorrectionsToDatabase(
  supabase: SupabaseClient,
  input: {
    paperId: string;
    userId: string;
    assignmentRow?: { raw_text?: string | null; requirements?: unknown } | null;
    corrections: ExtractedCorrections;
  },
): Promise<string[]> {
  const { paperId, userId, assignmentRow, corrections } = input;
  if (!corrections.correctedFields.length) return [];

  const { nextRequirements, changedFields } = applyCorrectionsToRequirements(
    assignmentRow?.requirements ?? null,
    corrections,
  );
  const metaPatch = buildPaperMetaPatchFromCorrections(corrections);
  const now = new Date().toISOString();
  const writes: PromiseLike<unknown>[] = [];

  if (changedFields.length > 0) {
    writes.push(
      supabase
        .from("assignments")
        .update({ requirements: nextRequirements })
        .eq("paper_id", paperId),
    );
  }
  if (Object.keys(metaPatch).length > 0) {
    writes.push(
      supabase
        .from("papers")
        .update({ ...metaPatch, updated_at: now })
        .eq("id", paperId)
        .eq("user_id", userId),
    );
  }
  writes.push(
    writePaperContext(supabase, paperId, userId, (prev) => {
      if (!prev.readback) return prev;
      return {
        ...prev,
        readback: {
          ...prev.readback,
          mustInclude: mergeReadbackMustInclude(prev.readback.mustInclude ?? [], corrections),
        },
      };
    }).catch(() => undefined),
  );

  await Promise.all(writes);
  return changedFields;
}

export async function applyContinuousTurnSideEffects(
  supabase: SupabaseClient,
  input: {
    paperId: string;
    userId: string;
    sharedDoc: SharedPaperDocument;
    assignmentRow?: { raw_text?: string | null; requirements?: unknown } | null;
    studentMessage: string;
    sectionHint?: string | null;
    focusSectionId?: string | null;
    payload: ContinuousTurnPayload | null;
    corrections: ExtractedCorrections;
    earlierStudentMessages?: string[];
    /** #505: true on the turn where captureAssignmentFromChat saved the student's assignment message. */
    assignmentCapturedThisTurn?: boolean;
  },
): Promise<ContinuousApplyResult> {
  const { paperId, userId, sharedDoc, assignmentRow, studentMessage, payload, corrections } = input;
  const sectionHint = input.sectionHint ?? null;
  let currentDoc = sharedDoc;
  let docUpdated = false;
  let updatedTitle: string | null = null;

  if (payload) {
    const planned = planContinuousDocumentOps({
      doc: currentDoc,
      studentMessage,
      sectionHint,
      focusSectionId: input.focusSectionId ?? null,
      payload,
      assignmentRawText: assignmentRow?.raw_text ?? null,
      earlierStudentMessages: input.earlierStudentMessages ?? [],
      assignmentCapturedThisTurn: input.assignmentCapturedThisTurn,
    });
    // Each line's decision and why (added, covered by which update, already saved, or dropped), no student text.
    console.info("[capture]", planned.decision);

    if (planned.studentOps.length > 0 || planned.pauOps.length > 0) {
      const { patchSharedDocument } = await import("@/lib/server/papers/shared-document-store");

      if (planned.studentOps.length > 0) {
        const studentRes = await patchSharedDocument(supabase, {
          paperId,
          userId,
          baseVersion: currentDoc.version,
          actor: "student",
          ops: planned.studentOps,
        });
        if (studentRes.ok) {
          currentDoc = studentRes.document;
          docUpdated = true;
          if (studentRes.titleChanged) updatedTitle = studentRes.document.title;
        }
      }

      if (planned.pauOps.length > 0) {
        const pauRes = await patchSharedDocument(supabase, {
          paperId,
          userId,
          baseVersion: currentDoc.version,
          actor: "pau",
          ops: planned.pauOps,
        });
        if (pauRes.ok) {
          currentDoc = pauRes.document;
          docUpdated = true;
          if (pauRes.titleChanged) updatedTitle = pauRes.document.title;
        } else if ("reReadRequired" in pauRes && pauRes.reReadRequired) {
          // Student always wins silently: drop only conflicting Pau ops and apply remaining ops on the fresh doc.
          currentDoc = pauRes.document;
          const remainingOps = planned.pauOps.filter(
            (op) => !overlapsConflict(targetForOp(op), pauRes.conflictingTargets),
          );
          if (remainingOps.length > 0) {
            const retryRes = await patchSharedDocument(supabase, {
              paperId,
              userId,
              baseVersion: currentDoc.version,
              actor: "pau",
              ops: remainingOps,
            });
            if (retryRes.ok) {
              currentDoc = retryRes.document;
              docUpdated = true;
              if (retryRes.titleChanged) updatedTitle = retryRes.document.title;
            }
          }
        }
      }
    }
  }

  const correctedFields = await applyB3CorrectionsToDatabase(supabase, {
    paperId,
    userId,
    assignmentRow,
    corrections,
  });

  return {
    docUpdated,
    updatedTitle,
    correctedFields,
    document: currentDoc,
  };
}
