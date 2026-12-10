import { paperDraftsFromRows } from "@/lib/papers/draft-box";
import { portalSections } from "@/lib/papers/load";
import { sectionTextHashes } from "@/lib/papers/section-text-hash";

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