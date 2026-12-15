import { paperDraftsFromRows } from "@/lib/papers/draft-box";
import { portalSections } from "@/lib/papers/load";
import { sectionTextHashes } from "@/lib/papers/section-text-hash";
import { parseSharedDocument, SHARED_DOCUMENT_FIELD_KEY, type SharedPaperDocument } from "@/lib/papers/shared-document";
import { sectionStudentSentences, sectionStudentText } from "@/lib/papers/section-student-sentences";

type AutosaveRow = { field_key: string; draft_text: string | null };

export function pauGradeContextFromAutosaves(saves: AutosaveRow[]) {
  let session: unknown = null;
  const sessionRow = saves.find((row) => row.field_key === "loop_session");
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
  const drafts = paperDraftsFromRows(saves);
  const currentHashes = sectionTextHashes(sections, drafts);
  return { sections, drafts, currentHashes };
}
/**
 * #490: the living Skeleton is where the continuous chat saves the student's sentences. Pau's Grade read only
 * the old loop session and draft boxes, so a finished Skeleton draft looked empty and scored 0%.
 * When the Skeleton holds the student's sentences, it is the paper that gets graded.
 */
export function gradeSourceFromSkeleton(
  saves: AutosaveRow[],
  legacy: { sections: { key: string; title: string; kind: string; status: string }[]; drafts: Record<string, string>; thesis: string },
  // #496: the Skeleton as the student sees it (loadSharedDocument), when the caller has it.
  loadedDoc?: SharedPaperDocument | null,
): {
  sections: { key: string; title: string; kind: string; status: string }[];
  drafts: Record<string, string>;
  sectionSentences?: Record<string, string[]>;
  thesis: string;
  fromSkeleton: boolean;
} {
  const raw = saves.find((row) => row.field_key === SHARED_DOCUMENT_FIELD_KEY)?.draft_text ?? null;
  const doc: SharedPaperDocument | null = loadedDoc ?? parseSharedDocument(raw);
  if (!doc) return { ...legacy, fromSkeleton: false };
  const ordered = [...doc.sections].sort((a, b) => a.order - b.order);
  // #496: one reader for every student sentence in the section, including ones added with "+ Add sentence".
  const textOf = (s: (typeof ordered)[number]) => sectionStudentText(s);
  if (!ordered.some((s) => textOf(s))) return { ...legacy, fromSkeleton: false };
  const sections = ordered.map((s) => ({ key: s.id, title: s.title, kind: s.role || "body", status: "confirmed" }));
  const drafts: Record<string, string> = {};
  const sectionSentences: Record<string, string[]> = {};
  for (const s of ordered) {
    drafts[s.id] = textOf(s);
    // #510: keep each saved Skeleton sentence separate so unpunctuated lines are never merged on re-split.
    sectionSentences[s.id] = sectionStudentSentences(s);
  }
  const intro = ordered.find((s) => s.role === "intro") ?? ordered[0];
  const thesis = legacy.thesis || (intro ? (intro.sentences?.[0]?.text ?? textOf(intro)).trim() : "");
  return { sections, drafts, sectionSentences, thesis, fromSkeleton: true };
}

/**
 * #501: the hashes a grade is stored with come from the Skeleton (gradeSourceFromSkeleton). The GET and the
 * server-rendered seed hashed the old loop session instead, so a Skeleton paper's grade always read "Out of date",
 * even right after grading. Compare against the same source the grade used.
 */
export function currentGradeHashesFromSaves(
  saves: AutosaveRow[],
  loadedDoc?: SharedPaperDocument | null,
): Record<string, string> {
  const legacy = pauGradeContextFromAutosaves(saves);
  const graded = gradeSourceFromSkeleton(
    saves,
    { sections: legacy.sections, drafts: legacy.drafts, thesis: "" },
    loadedDoc,
  );
  return graded.fromSkeleton ? sectionTextHashes(graded.sections, graded.drafts) : legacy.currentHashes;
}
