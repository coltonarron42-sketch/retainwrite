import { sectionHasStudentText, sectionLabel } from "@/lib/papers/active-section";
import { parseSharedDocument, type SharedPaperDocument } from "@/lib/papers/shared-document";

/** Spoken names of the Skeleton sections that have none of the student's writing (P2 #440). */
export function emptySectionLabels(doc: SharedPaperDocument | null | undefined): string[] {
  if (!doc) return [];
  return doc.sections
    .slice()
    .sort((a, b) => a.order - b.order)
    .filter((s) => !sectionHasStudentText(s))
    .map((s) =>
      s.notes.some((n) => !n.addressed && n.text.trim().length > 0)
        ? `${sectionLabel(s.title)} has an idea, no sentences yet`
        : sectionLabel(s.title),
    );
}

/** The same list, read from the paper's saved rows the flow routes already loaded (no extra read). */
export function emptySectionLabelsFromSaves(rows: readonly { field_key: string; draft_text: string | null }[] | null | undefined): string[] {
  const row = (rows ?? []).filter((r) => r.field_key === "shared_document")[0];
  return emptySectionLabels(parseSharedDocument(row?.draft_text ?? null));
}
