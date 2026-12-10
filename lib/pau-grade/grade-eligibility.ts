import { studentDraftText } from "@/lib/drafting/write-order";

/** Manual Pau grade is allowed once the paper has any saved student prose. */
export function paperHasSavedStudentSentence(
  sections: { key: string; status?: string | null }[],
  drafts: Record<string, string | null | undefined>,
): boolean {
  for (const section of sections) {
    if ((section.status ?? "confirmed") !== "confirmed") continue;
    if (studentDraftText(drafts, section.key).trim()) return true;
  }
  return false;
}